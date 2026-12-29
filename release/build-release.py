"""Build a Windows installation ZIP and optionally a signed GitHub update."""
import argparse
import base64
import hashlib
import json
import re
import subprocess
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

PROJECT = Path(__file__).resolve().parent.parent
RUNTIME = (
    "worker.js", "folder.js", "signals.js", "telegram-web.js", "telegram-events.js",
    "panel.html", "panel.css", "panel.js", "browser-updater.js",
)
ASSET = "telegram-copier-browser-update.json"
EA_ASSET = "telegram-copier-mt5-update.json"
MT5_FILES = ("Setup MT5.cmd", "Start MT5.cmd", "mt5/Setup-MT5-Folder.ps1",
             "mt5/Start-MT5.ps1", "mt5/EA-Update.ps1", "mt5/TelegramCopier.ex5", "mt5/README.md")


def openssl(*arguments, data=None):
    return subprocess.check_output(["openssl", *map(str, arguments)], input=data)


def encode(data):
    return base64.b64encode(data).decode("ascii")


def read_extension(source, tag):
    manifest = json.loads((source / "manifest.json").read_bytes())
    version = tag.removeprefix("v") if tag is not None else manifest["version"]
    if not re.fullmatch(r"(?:0|[1-9]\d{0,4})(?:\.(?:0|[1-9]\d{0,4})){0,3}", version):
        raise ValueError("Invalid browser manifest version.")
    parts = list(map(int, version.split(".")))
    if not any(parts) or max(parts) > 65535:
        raise ValueError("Invalid browser manifest version.")
    manifest["version"] = version
    files = {name: (source / name).read_bytes() for name in (*RUNTIME, "update-config.js")}
    return manifest, files


def write_mt5_files(archive, config):
    for name in MT5_FILES:
        archive.write(PROJECT / name, name)
    if config:
        archive.writestr("mt5/ea-update.json", json.dumps(config, indent=2) + "\n")


def write_installer(output, manifest, files, ea_config=None):
    with ZipFile(output / "TelegramCopier.zip", "x", ZIP_DEFLATED) as archive:
        archive.write(PROJECT / "INSTALL.md", "README.md")
        start_brave = "Start Brave - Background Monitoring.cmd"
        archive.write(PROJECT / start_brave, start_brave)
        write_mt5_files(archive, ea_config)
        archive.writestr("extension/manifest.json", json.dumps(manifest, indent=2) + "\n")
        for name, data in files.items():
            archive.writestr(f"extension/{name}", data)


def sign(payload, key):
    data = json.dumps(payload, separators=(",", ":")).encode()
    return {
        "payload": encode(data),
        "signature": encode(openssl("dgst", "-sha256", "-sign", key, data=data)),
    }


def build(source, repository, key, output, tag=None):
    if not re.fullmatch(r"[A-Za-z0-9-]+/[A-Za-z0-9_.-]+", repository):
        raise ValueError("Use a GitHub repository in owner/name form.")
    manifest, files = read_extension(source, tag)
    public_key = encode(openssl("pkey", "-in", key, "-pubout", "-outform", "DER"))
    # Reject non-RSA keys before publishing a package the browser cannot verify.
    openssl("rsa", "-in", key, "-check", "-noout")
    files["update-config.js"] = (
        f"export const UPDATE_REPOSITORY = {json.dumps(repository)};\n"
        f"export const RELEASE_PUBLIC_KEY = {json.dumps(public_key)};\n"
    ).encode()
    envelope = sign({
        "repository": repository,
        "manifest": manifest,
        "files": {name: encode(data) for name, data in files.items()},
    }, key)
    ea_source = (PROJECT / "mt5/TelegramCopier.mq5").read_text(encoding="utf-8")
    version_match = re.search(r'^#property\s+version\s+"([0-9]{1,4}\.[0-9]{1,4})"', ea_source, re.MULTILINE)
    if not version_match:
        raise ValueError("MT5 EA source needs a numeric version property.")
    ea_version = version_match[1]
    ea_binary = (PROJECT / "mt5/TelegramCopier.ex5").read_bytes()
    ea_identity = {"version": ea_version, "sha256": hashlib.sha256(ea_binary).hexdigest()}
    ea_envelope = sign({"repository": repository, "component": "TelegramCopier.ex5",
                        **ea_identity, "binary": encode(ea_binary)}, key)
    certificate = openssl("req", "-new", "-x509", "-sha256", "-key", key, "-days", "3650",
                          "-subj", "/CN=Telegram Copier Release/", "-outform", "DER")
    ea_config = {"repository": repository, "certificate": encode(certificate), "bundled": ea_identity}

    output.mkdir(parents=True, exist_ok=False)
    (output / ASSET).write_text(json.dumps(envelope, separators=(",", ":")) + "\n", encoding="utf-8")
    (output / EA_ASSET).write_text(json.dumps(ea_envelope, separators=(",", ":")) + "\n", encoding="utf-8")
    write_installer(output, manifest, files, ea_config)
    with ZipFile(output / f"TelegramCopier-MT5-v{ea_version}.zip", "x", ZIP_DEFLATED) as archive:
        archive.write(PROJECT / "mt5/README.md", "README.md")
        write_mt5_files(archive, ea_config)
    return output


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--repository", help="GitHub owner/name for the public release repository")
    parser.add_argument("--signing-key", type=Path, help="Publisher's private RSA PEM file")
    parser.add_argument("--local", action="store_true", help="Build an install ZIP from the local extension files")
    parser.add_argument("--output", required=True, type=Path, help="New release output directory")
    parser.add_argument("--source", type=Path, default=PROJECT / "extension")
    parser.add_argument("--tag", help="GitHub release tag, such as v0.3.0. Defaults to the source manifest version.")
    args = parser.parse_args()
    if args.local:
        if args.repository or args.signing_key:
            parser.error("--local cannot be combined with --repository or --signing-key")
        manifest, files = read_extension(args.source, args.tag)
        args.output.mkdir(parents=True, exist_ok=False)
        config_path = PROJECT / "mt5/ea-update.json"
        config = json.loads(config_path.read_bytes()) if config_path.is_file() else None
        write_installer(args.output, manifest, files, config)
        print(args.output / "TelegramCopier.zip")
    else:
        if not args.repository or not args.signing_key:
            parser.error("--repository and --signing-key are required for signed releases")
        print(build(args.source, args.repository, args.signing_key, args.output, args.tag))
