#property strict
#property version "1.04"
input bool AllowLiveAccount=false;
input int  InboxIntervalMs=200;
input string GoldSymbol="";
input bool CheckForUpdates=true;

const string ROOT="TelegramGoldCopier\\";
const ulong MAGIC=517200;
const string EA_VERSION="1.04";
const string RELEASE_API="https://api.github.com/repos/LocalCiggyShop/Telegram-Copier/releases/latest";

struct Signal
{
   string key;
   string side;
   double lots;
   int points;
   string target;
   double low;
   double high;
   double sl;
   double tp;
   bool missing_target;
   bool allow_entry;
   string fingerprint;
   datetime sent_at;
};
Signal pending[];
int lock_handle=INVALID_HANDLE;
long login=0;
string server="", enabled_peer="", trade_symbol="";
double trade_point=0;
int trade_digits=0;
bool unresolved=false;
ulong next_update_check=0;

string AccountId() { return (string)login; }
string Identity() { return "TGC2\t"+AccountId()+"\t"+server+"\t"+trade_symbol+"\t"; }
string Peer(const string key) { return StringSubstr(key,0,StringFind(key,"-")); }

bool DigitsOnly(const string value)
{
   if(StringLen(value)<1 || StringLen(value)>18) return false;
   for(int i=0;i<StringLen(value);i++)
   {
      ushort c=StringGetCharacter(value,i);
      if(c<48 || c>57) return false;
   }
   return true;
}

int EAVersionNumber(const string version)
{
   string parts[];
   if(StringSplit(version,'.',parts)!=2 || StringLen(parts[0])>4 || StringLen(parts[1])>4 ||
      !DigitsOnly(parts[0]) || !DigitsOnly(parts[1])) return -1;
   return (int)(StringToInteger(parts[0])*10000+StringToInteger(parts[1]));
}

string LatestEAVersion(const string response)
{
   const string prefix="\"TelegramCopier-MT5-v";
   int start=0;
   while((start=StringFind(response,prefix,start))>=0)
   {
      const int value=start+StringLen(prefix);
      // Asset names are JSON values. Quoted mentions in release notes are escaped.
      if(start==0 || StringGetCharacter(response,start-1)!='\\')
      {
         const int end=StringFind(response,".zip\"",value);
         if(end>value && end-value<=9)
         {
            const string version=StringSubstr(response,value,end-value);
            if(EAVersionNumber(version)>=0) return version;
         }
      }
      start=value;
   }
   return "";
}

void CheckEAUpdateWhenPaused(const ulong now)
{
   if(!CheckForUpdates || MQLInfoInteger(MQL_TESTER) || now<next_update_check) return;
   next_update_check=now+60000;
   // WebRequest blocks the EA thread. Check only while new entries are paused.
   const string entries=Read("entries.tsv");
   if(entries!="" && entries!=Identity()+"0\tEND") return;
   next_update_check=now+86400000;
   char request[],body[];
   string response_headers;
   ResetLastError();
   const int code=WebRequest("GET",RELEASE_API,"User-Agent: Telegram-Copier-MT5\r\nAccept: application/vnd.github+json\r\n",
                             2000,request,body,response_headers);
   if(code!=200)
   {
      if(code==-1) Print("Telegram Copier could not check updates (",GetLastError(),"). Allow https://api.github.com for WebRequest in MT5 Options > Expert Advisors.");
      else Print("Telegram Copier update check got GitHub HTTP ",code,".");
      return;
   }
   const string latest=LatestEAVersion(CharArrayToString(body,0,WHOLE_ARRAY,CP_UTF8));
   if(latest=="") { Print("Telegram Copier could not find the EA in the latest GitHub release."); return; }
   if(EAVersionNumber(latest)>EAVersionNumber(EA_VERSION))
      Print("Telegram Copier EA v",latest," available: https://github.com/LocalCiggyShop/Telegram-Copier/releases/latest");
   else Print("Telegram Copier EA v",EA_VERSION," is up to date.");
}

bool KeyValid(const string key)
{
   const int dash=StringFind(key,"-");
   return dash>0 && DigitsOnly(StringSubstr(key,0,dash)) && DigitsOnly(StringSubstr(key,dash+1));
}

string Read(const string name,string &second,const bool read_second=true)
{
   second="";
   int h=FileOpen(ROOT+name,FILE_READ|FILE_TXT|FILE_ANSI|FILE_SHARE_READ|FILE_SHARE_WRITE,0,CP_UTF8);
   if(h==INVALID_HANDLE) return "";
   string line=FileReadString(h);
   if(read_second && !FileIsEnding(h)) second=FileReadString(h);
   FileClose(h);
   return line;
}

string Read(const string name)
{
   string unused;
   return Read(name,unused,false);
}

bool FreshPost(const datetime sent_at)
{
   const long age=(long)TimeGMT()-(long)sent_at;
   return sent_at>0 && age>=-2 && age<5;
}

bool Write(const string name,const string value)
{
   string temp=ROOT+name+".tmp";
   int h=FileOpen(temp,FILE_WRITE|FILE_TXT|FILE_ANSI,0,CP_UTF8);
   if(h==INVALID_HANDLE) return false;
   bool ok=FileWriteString(h,value+"\r\n")>0;
   FileFlush(h);
   FileClose(h);
   return ok && FileMove(temp,0,ROOT+name,FILE_REWRITE);
}

bool Receipt(const string key,const string message)
{
   const bool saved=Write("receipt-"+key+".txt",message);
   Print("Telegram Copier ",key," ",message);
   return saved;
}

bool Exists(const string name) { return FileIsExist(ROOT+name); }
bool Remove(const string name) { return FileDelete(ROOT+name); }
bool Move(const string from,const string to) { return FileMove(ROOT+from,0,ROOT+to,0); }

bool Parse(const string line,Signal &s)
{
   string f[];
   int n=StringSplit(line,9,f);
   if(n<14 || n>20 || f[n-1]!="END" ||
      f[0]!="TGC2" || f[1]!=AccountId() || f[2]!=server || f[3]!=trade_symbol ||
      !KeyValid(f[4]) || (f[5]!="buy" && f[5]!="sell")) return false;
   s.key=f[4]; s.side=f[5]; s.allow_entry=f[6]=="1"; s.lots=StringToDouble(f[7]);
   s.points=(int)StringToInteger(f[8]); s.target=f[9]; s.low=StringToDouble(f[10]);
   s.high=StringToDouble(f[11]); s.sl=StringToDouble(f[12]); s.tp=0;
   s.missing_target=false; s.fingerprint=s.side;
   s.sent_at=0;
   int target=s.target=="fixed" ? 0 : (int)StringToInteger(s.target);
   if(!MathIsValidNumber(s.lots) || s.lots<=0 || s.points<1 || s.points>1000000 ||
      (s.target!="fixed" && (target<1 || target>6))) return false;
   if(s.low==0) return n==14 && s.high==0 && s.sl==0;
   if(s.low<=0 || s.high<s.low || s.sl<=0 || n<15 ||
      (s.side=="buy" ? s.sl>=s.low : s.sl<=s.high)) return false;
   for(int i=10;i<n-1;i++)
   {
      const double p=StringToDouble(f[i]);
      if(!MathIsValidNumber(p) || p<=0) return false;
      if(i>=13 && (s.side=="buy" ? p<=s.high : p>=s.low)) return false;
      s.fingerprint+=":"+DoubleToString(p,8);
   }
   s.missing_target=target>n-14;
   if(target>0 && !s.missing_target) s.tp=StringToDouble(f[12+target]);
   return true;
}

bool TradeReady()
{
   return AccountInfoInteger(ACCOUNT_LOGIN)==login && AccountInfoString(ACCOUNT_SERVER)==server &&
      (AllowLiveAccount || AccountInfoInteger(ACCOUNT_TRADE_MODE)==ACCOUNT_TRADE_MODE_DEMO) &&
      TerminalInfoInteger(TERMINAL_CONNECTED) && TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) &&
      MQLInfoInteger(MQL_TRADE_ALLOWED) && AccountInfoInteger(ACCOUNT_TRADE_ALLOWED) &&
      AccountInfoInteger(ACCOUNT_TRADE_EXPERT);
}

bool Quote(MqlTick &tick)
{
   return TradeReady() && SymbolInfoTick(trade_symbol,tick) && tick.bid>0 && tick.ask>=tick.bid &&
      TimeTradeServer()-tick.time<=30;
}

bool Aligned(const double value,const double step)
{
   return step>0 && MathAbs(value/step-MathRound(value/step))<0.00001;
}

bool ValidStops(const string side, const double sl, const double tp, const MqlTick &tick,const bool modify)
{
   double price=side=="buy" ? tick.bid : tick.ask;
   double inc=SymbolInfoDouble(trade_symbol,SYMBOL_TRADE_TICK_SIZE);
   double limit=(double)SymbolInfoInteger(trade_symbol,SYMBOL_TRADE_STOPS_LEVEL);
   if(modify) limit=MathMax(limit,(double)SymbolInfoInteger(trade_symbol,SYMBOL_TRADE_FREEZE_LEVEL));
   double distance=limit*trade_point;
   double sign=side=="buy" ? 1 : -1;
   double slgap=(price-sl)*sign,tpgap=(tp-price)*sign;
   return (sl==0 || (Aligned(sl,inc) && slgap>0 && slgap+1e-8>=distance)) &&
          (tp==0 || (Aligned(tp,inc) && tpgap>0 && tpgap+1e-8>=distance));
}

ulong SelectCopied(const ulong id,const string side)
{
   for(int i=PositionsTotal()-1;i>=0;i--)
   {
      ulong ticket=PositionGetTicket(i);
      if(ticket==0 || (ulong)PositionGetInteger(POSITION_IDENTIFIER)!=id) continue;
      if(PositionGetString(POSITION_SYMBOL)!=trade_symbol || (ulong)PositionGetInteger(POSITION_MAGIC)!=MAGIC ||
         PositionGetInteger(POSITION_TYPE)!=(side=="buy" ? POSITION_TYPE_BUY : POSITION_TYPE_SELL)) return 0;
      if(AccountInfoInteger(ACCOUNT_MARGIN_MODE)!=ACCOUNT_MARGIN_MODE_RETAIL_HEDGING)
      {
         if(!HistorySelectByPosition(id)) return 0;
         for(int j=0;j<HistoryDealsTotal();j++)
         {
            const ulong deal=HistoryDealGetTicket(j);
            if(HistoryDealGetInteger(deal,DEAL_ENTRY)==DEAL_ENTRY_IN &&
               (ulong)HistoryDealGetInteger(deal,DEAL_MAGIC)!=MAGIC) return 0;
         }
      }
      return ticket;
   }
   return 0;
}

string Protect(const ulong id,const string side,const double sl,double tp,const int points)
{
   MqlTick tick;
   if(!Quote(tick)) return "No fresh quote or permission to update TP/SL";
   ulong ticket=SelectCopied(id,side);
   if(ticket==0) return "Copied position is closed or its identity changed";
   if(points>0)
   {
      double step=SymbolInfoDouble(trade_symbol,SYMBOL_TRADE_TICK_SIZE);
      if(step<=0) return "Broker tick size is unavailable";
      const double entry=PositionGetDouble(POSITION_PRICE_OPEN);
      double grid=(entry+(side=="buy" ? 1 : -1)*points*trade_point)/step;
      tp=NormalizeDouble((side=="buy" ? MathCeil(grid-1e-9) : MathFloor(grid+1e-9))*step,trade_digits);
   }
   double oldsl=PositionGetDouble(POSITION_SL),oldtp=PositionGetDouble(POSITION_TP);
   if(sl==oldsl && tp==oldtp) return "";
   if(!ValidStops(side,sl==oldsl ? 0 : sl,tp==oldtp ? 0 : tp,tick,true))
      return "TP/SL is invalid at the current broker quote";
   MqlTradeRequest req={};
   MqlTradeResult result={};
   req.action=TRADE_ACTION_SLTP; req.position=ticket; req.symbol=trade_symbol;
   req.sl=sl==0 ? oldsl : sl;
   req.tp=tp==0 ? oldtp : tp;
   if(!OrderSend(req,result) || (result.retcode!=TRADE_RETCODE_DONE && result.retcode!=TRADE_RETCODE_NO_CHANGES))
      return StringFormat("TP/SL update returned %u. Check MT5.",result.retcode);
   return "";
}

bool HasFiles(const string mask)
{
   string name;
   long search=FileFindFirst(ROOT+mask,name);
   if(search==INVALID_HANDLE) return false;
   FileFindClose(search);
   return true;
}

bool ExistingGold()
{
   if(AccountInfoInteger(ACCOUNT_MARGIN_MODE)==ACCOUNT_MARGIN_MODE_RETAIL_HEDGING) return false;
   if(PositionSelect(trade_symbol)) return true;
   for(int i=OrdersTotal()-1;i>=0;i--)
      if(OrderGetTicket(i)>0 && OrderGetString(ORDER_SYMBOL)==trade_symbol) return true;
   return false;
}

bool Temporary(const uint code)
{
   return code==TRADE_RETCODE_REQUOTE || code==TRADE_RETCODE_PRICE_CHANGED ||
      code==TRADE_RETCODE_PRICE_OFF || code==TRADE_RETCODE_MARKET_CLOSED;
}

bool Declined(const uint code)
{
   return Temporary(code) || code==TRADE_RETCODE_REJECT || code==TRADE_RETCODE_INVALID ||
      code==TRADE_RETCODE_INVALID_VOLUME || code==TRADE_RETCODE_INVALID_STOPS ||
      code==TRADE_RETCODE_INVALID_FILL || code==TRADE_RETCODE_NO_MONEY || code==TRADE_RETCODE_TRADE_DISABLED;
}

void RefreshEntries()
{
   string control=Read("entries.tsv"),fields[];
   enabled_peer="";
   if(StringFind(control,Identity())==0 && StringSplit(control,9,fields)==6 &&
      DigitsOnly(fields[4]) && fields[4]!="0" && fields[5]=="END") enabled_peer=fields[4];
}

bool Finish(const Signal &s,const string file,const string message)
{
   if(!Receipt(s.key,message))
   {
      if(StringFind(file,"work-")==0) unresolved=true;
      return StringFind(file,"work-")==0;
   }
   Remove(file);
   return true;
}

bool FinishCancellation(const Signal &s,const string file,const string cancel)
{
   if(!Finish(s,file,"Cancelled")) return false;
   Remove(cancel);
   return true;
}

// True means the command is terminal and can be removed from the pending list.
bool Enter(const Signal &s,const MqlTick &tick,const string file)
{
   if(unresolved || enabled_peer!=Peer(s.key)) return false;
   const bool buy=s.side=="buy";
   const double price=buy ? tick.ask : tick.bid;
   if(s.low>0 && (price<s.low || price>s.high)) return false;
   if(ExistingGold()) return Finish(s,file,"Rejected: gold already has an order or position on this netting account");
   const double step=SymbolInfoDouble(trade_symbol,SYMBOL_VOLUME_STEP);
   if(!Aligned(s.lots,step) || s.lots<SymbolInfoDouble(trade_symbol,SYMBOL_VOLUME_MIN) ||
      s.lots>SymbolInfoDouble(trade_symbol,SYMBOL_VOLUME_MAX)) return Finish(s,file,"Rejected: lot size is outside broker limits");
   if(!ValidStops(s.side,s.sl,s.tp,tick,false)) return Finish(s,file,"Rejected: stops are invalid at the broker quote");

   MqlTradeRequest req={};
   MqlTradeCheckResult check={};
   MqlTradeResult result={};
   req.action=TRADE_ACTION_DEAL; req.symbol=trade_symbol; req.type=buy ? ORDER_TYPE_BUY : ORDER_TYPE_SELL;
   req.price=price; req.sl=s.sl; req.tp=s.tp; req.volume=s.lots; req.magic=MAGIC;
   req.comment="TGC "+StringSubstr(s.key,0,26); req.deviation=10;
   long execution=SymbolInfoInteger(trade_symbol,SYMBOL_TRADE_EXEMODE);
   long filling=SymbolInfoInteger(trade_symbol,SYMBOL_FILLING_MODE);
   if(execution==SYMBOL_TRADE_EXECUTION_INSTANT || execution==SYMBOL_TRADE_EXECUTION_REQUEST ||
      (filling&SYMBOL_FILLING_FOK)!=0) req.type_filling=ORDER_FILLING_FOK;
   else if((filling&SYMBOL_FILLING_IOC)!=0) req.type_filling=ORDER_FILLING_IOC;
   else return Finish(s,file,"Rejected: gold supports neither FOK nor IOC");

   if(!OrderCheck(req,check))
   {
      if(s.low>0 && Temporary(check.retcode)) return false;
      return Finish(s,file,"Preflight declined: "+(string)check.retcode+" "+check.comment);
   }
   // Check controls close to submission, including on the fast tick path for waiting entries.
   RefreshEntries();
   if(enabled_peer!=Peer(s.key)) return false;
   if(s.low>0)
   {
      const string cancel="cancel-"+s.key+".txt";
      if(Read(cancel)=="CANCEL") return FinishCancellation(s,file,cancel);
   }
   const string work="work-"+s.key+".tsv";
   if(!Move(file,work)) return false;
   if(!Write("receipt-"+s.key+".txt","Submitting to MT5. Check MT5 if this status persists."))
   {
      Move(work,file);
      return false;
   }
   if(s.low==0 && !FreshPost(s.sent_at))
      return Finish(s,work,"Skipped: Telegram post became too old before order submission");
   const bool submitted=OrderSend(req,result);
   if(Declined(result.retcode))
   {
      if(s.low>0 && Temporary(result.retcode) && Move(work,file))
      {
         Receipt(s.key,"Waiting for entry range; broker requested a fresh quote");
         return false;
      }
      return Finish(s,work,"Broker declined: "+(string)result.retcode+" "+result.comment);
   }
   ulong id=0;
   if(submitted && (result.retcode==TRADE_RETCODE_DONE || result.retcode==TRADE_RETCODE_DONE_PARTIAL) &&
      result.deal>0 && HistoryDealSelect(result.deal))
      id=(ulong)HistoryDealGetInteger(result.deal,DEAL_POSITION_ID);
   if(id==0)
   {
      unresolved=true;
      Receipt(s.key,"Review in MT5: order outcome unknown. Order "+(string)result.order+
              ", return code "+(string)result.retcode);
      return true;
   }
   if(s.low==0 && !Write("short-"+s.key+".tsv",
                        Identity()+s.side+"\t"+(string)id+"\t"+s.target))
   {
      unresolved=true;
      Receipt(s.key,"Review in MT5: filled, but could not save the position for later details");
      return true;
   }
   string note=s.low==0 ? "Filled; awaiting Telegram stop loss" : "Filled";
   if(s.target=="fixed")
   {
      const string issue=Protect(id,s.side,s.sl,0,s.points);
      if(issue!="") note+=". Fixed TP needs review: "+issue;
      else note+=". Fixed take profit applied";
   }
   return Finish(s,work,note+" (position "+(string)id+")");
}

bool Follow(const Signal &s,const string file)
{
   string name,found="",match[];
   int count=0;
   long search=FileFindFirst(ROOT+"short-"+Peer(s.key)+"-*.tsv",name);
   if(search==INVALID_HANDLE) return false;
   do
   {
      string values[];
      const string record=Read(name);
      if(StringFind(record,Identity())==0 && StringSplit(record,9,values)==7 && values[4]==s.side)
      {
         count++;
         found=name;
         ArrayCopy(match,values);
      }
   } while(FileFindNext(search,name));
   FileFindClose(search);
   if(count==0) return false;
   if(count>1) return Finish(s,file,"Review: multiple same-direction instant entries are awaiting details");
   int index=match[6]=="fixed" ? 0 : (int)StringToInteger(match[6]);
   string f[];
   const int fields=StringSplit(Read(file),9,f);
   if(index>fields-14) return Finish(s,file,"Rejected: the selected Telegram take profit is missing");
   const string issue=Protect((ulong)StringToInteger(match[5]),s.side,s.sl,
                             index==0 ? 0 : StringToDouble(f[12+index]),0);
   if(issue=="" || StringFind(issue,"Copied position is closed")==0)
   {
      const string short_key=StringSubstr(found,6,StringLen(found)-10);
      Receipt(short_key,issue=="" ? "Telegram levels applied" : issue);
      Remove(found);
      Write("last-"+Peer(s.key)+"-"+s.side+".txt",s.fingerprint);
   }
   return Finish(s,file,issue=="" ? "Updated the existing instant entry" : issue);
}

void AddPending(const Signal &s)
{
   int n=ArraySize(pending);
   if(ArrayResize(pending,n+1)==n+1) pending[n]=s;
}

void Process(const string name)
{
   Signal s;
   string timestamp,fields[];
   if(!Parse(Read(name,timestamp),s) || name!="order-"+s.key+".tsv") return;
   if(StringSplit(timestamp,9,fields)==2 && fields[0]=="SENT" && DigitsOnly(fields[1]))
      s.sent_at=(datetime)StringToInteger(fields[1]);
   if(Exists("receipt-"+s.key+".txt") || Exists("pending-"+s.key+".tsv") || Exists("work-"+s.key+".tsv"))
   {
      Remove(name);
      return;
   }
   if(s.low>0)
   {
      // Keep the inbox file until the terminal is ready to attempt protection.
      if(!TradeReady()) return;
      if(Follow(s,name)) return;
   }
   if(!FreshPost(s.sent_at))
   {
      Finish(s,name,s.sent_at==0 ? "Skipped: Telegram timestamp missing. Reload the Telegram Copier extension."
                                : "Skipped: Telegram post arrived too late for a new entry");
      return;
   }
   if(s.low>0)
   {
      if(!s.allow_entry) { Finish(s,name,"Skipped: entries were paused when details arrived"); return; }
      if(s.missing_target) { Finish(s,name,"Rejected: selected Telegram take profit is missing"); return; }
      const string signature="last-"+Peer(s.key)+"-"+s.side+".txt";
      if(Read(signature)==s.fingerprint) { Finish(s,name,"Duplicate entry details"); return; }
      const string saved="pending-"+s.key+".tsv";
      if(!Move(name,saved)) return;
      Write(signature,s.fingerprint);
      AddPending(s);
      Receipt(s.key,"Waiting for entry range");
   }
   else
   {
      MqlTick tick;
      if(!s.allow_entry || Peer(s.key)!=enabled_peer || unresolved || !Quote(tick))
         { Finish(s,name,"Skipped: copier paused, under review, or no fresh trade quote"); return; }
      Enter(s,tick,name);
   }
}

void CheckPending()
{
   MqlTick tick;
   if(ArraySize(pending)==0 || enabled_peer=="" || unresolved || !Quote(tick)) return;
   for(int i=0;i<ArraySize(pending);i++)
   {
      const string file="pending-"+pending[i].key+".tsv";
      if(Enter(pending[i],tick,file))
      {
         ArrayRemove(pending,i,1);
         return;
      }
   }
}

int OnInit()
{
   login=AccountInfoInteger(ACCOUNT_LOGIN);
   server=AccountInfoString(ACCOUNT_SERVER);
   if(login<=0 || server=="" ||
      (!AllowLiveAccount && AccountInfoInteger(ACCOUNT_TRADE_MODE)!=ACCOUNT_TRADE_MODE_DEMO))
   {
      Print("Telegram Copier requires a demo account or an explicit AllowLiveAccount input.");
      return INIT_FAILED;
   }
   string configured=GoldSymbol;
   StringTrimLeft(configured);
   StringTrimRight(configured);
   trade_symbol=configured=="" ? _Symbol : configured;
   if(configured=="")
   {
      string chart_symbol=trade_symbol;
      StringToUpper(chart_symbol);
      if(StringFind(chart_symbol,"XAUUSD")<0 && StringFind(chart_symbol,"GOLD")<0)
      {
         Print("Attach Telegram Copier to a gold chart or set GoldSymbol to the exact broker symbol.");
         return INIT_FAILED;
      }
   }
   if(!SymbolSelect(trade_symbol,true) ||
      !SymbolInfoDouble(trade_symbol,SYMBOL_POINT,trade_point) || trade_point<=0)
   {
      Print("Telegram Copier could not select broker symbol ",trade_symbol,". Check the exact symbol in Market Watch.");
      return INIT_FAILED;
   }
   trade_digits=(int)SymbolInfoInteger(trade_symbol,SYMBOL_DIGITS);
   FolderCreate("TelegramGoldCopier");
   lock_handle=FileOpen(ROOT+"ea.lock",FILE_READ|FILE_WRITE|FILE_BIN);
   if(lock_handle==INVALID_HANDLE) return INIT_FAILED;
   if(!Write("receiver.tsv",Identity()+(AccountInfoInteger(ACCOUNT_TRADE_MODE)==ACCOUNT_TRADE_MODE_DEMO ? "demo" : "live")))
      return INIT_FAILED;
   unresolved=HasFiles("work-*.tsv");
   string name;
   long search=FileFindFirst(ROOT+"pending-*.tsv",name);
   if(search!=INVALID_HANDLE)
   {
      do
      {
         Signal signal;
         if(Parse(Read(name),signal)) AddPending(signal);
      } while(FileFindNext(search,name));
      FileFindClose(search);
   }
   if(!EventSetMillisecondTimer(MathMax(100,InboxIntervalMs))) return INIT_FAILED;
   Print("Telegram Copier trading symbol: ",trade_symbol," (chart: ",_Symbol,")");
   Print("Telegram Copier folder: ",TerminalInfoString(TERMINAL_DATA_PATH),"\\MQL5\\Files\\TelegramGoldCopier");
   return INIT_SUCCEEDED;
}

void CheckCancellations()
{
   for(int i=ArraySize(pending)-1;i>=0;i--)
   {
      string key=pending[i].key;
      string cancel="cancel-"+key+".txt";
      if(Read(cancel)=="CANCEL" && FinishCancellation(pending[i],"pending-"+key+".tsv",cancel))
         ArrayRemove(pending,i,1);
   }
}

void OnTimer()
{
   static ulong next_housekeeping=0;
   const ulong now=GetTickCount64();
   const bool housekeeping=now>=next_housekeeping;
   if(housekeeping)
   {
      next_housekeeping=now+400;
      if(unresolved) unresolved=HasFiles("work-*.tsv");
      CheckCancellations();
   }
   string name,names[];
   long search=FileFindFirst(ROOT+"order-*.tsv",name);
   if(search!=INVALID_HANDLE)
   {
      do
      {
         int n=ArraySize(names);
         if(ArrayResize(names,n+1)==n+1) names[n]=name;
      } while(FileFindNext(search,name));
      FileFindClose(search);
   }
   if(ArraySize(names)>0 || (housekeeping && ArraySize(pending)>0)) RefreshEntries();
   // A short alert may have arrived in the same scan as its full follow-up.
   for(int i=0;i<ArraySize(names);i++)
   {
      for(int j=i+1;j<ArraySize(names);j++)
         if(StringLen(names[j])<StringLen(names[i]) ||
            (StringLen(names[j])==StringLen(names[i]) && StringCompare(names[j],names[i])<0))
         {
            string swap=names[i]; names[i]=names[j]; names[j]=swap;
         }
      Process(names[i]);
   }
   CheckPending();
   if(housekeeping && ArraySize(names)==0 && ArraySize(pending)==0 && !unresolved)
      CheckEAUpdateWhenPaused(now);
}

void OnTick()
{
   if(_Symbol!=trade_symbol) return;
   if(ArraySize(pending)==0 || enabled_peer=="" || unresolved) return;
   static ulong next=0;
   ulong now=GetTickCount64();
   if(now<next) return;
   next=now+150;
   CheckPending();
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   if(lock_handle!=INVALID_HANDLE) FileClose(lock_handle);
}
