"""Local upload policy. No customer content is sent to outside scanners."""
import io
import re
import zipfile
import zlib
import yara

EICAR_SIGNATURE = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"

_RULES = yara.compile(source=r"""
rule SuspiciousOfficeLaunch {
 strings:
  $a = "AutoOpen" ascii wide nocase
  $b = "Document_Open" ascii wide nocase
  $c = "Workbook_Open" ascii wide nocase
  $d = "WScript.Shell" ascii wide nocase
  $e = "powershell" ascii wide nocase
  $f = "ShellExecute" ascii wide nocase
 condition: any of ($a,$b,$c) and any of ($d,$e,$f)
}
rule SuspiciousScriptDownloader {
 strings:
  $a = "WScript.Shell" ascii wide nocase
  $b = "ADODB.Stream" ascii wide nocase
  $c = "XMLHTTP" ascii wide nocase
  $d = "DownloadString(" ascii wide nocase
  $e = "Invoke-Expression" ascii wide nocase
 condition: all of ($a,$b,$c) or all of ($d,$e)
}
rule ActivePdf {
 strings:
  $pdf = "%PDF-"
  $launch = "/Launch"
  $js = "/JavaScript"
  $open = "/OpenAction"
 condition: $pdf in (0..1024) and ($launch or ($js and $open))
}
""")
_BLOCKED = re.compile(r"\.(exe|dll|com|cmd|bat|msi|msc|ps1|vbs|js|hta|lnk|scr|sh|docm|xlsm|pptm|jar|cpl|vbe|wsf|jse|reg|pif|msix|apk|chm|xll)$|vbaproject\.bin$", re.I)


def scan_bytes(data: bytes) -> str:
    try:
        if EICAR_SIGNATURE in data or _RULES.match(data=data, timeout=3):
            return "infected"
    except yara.Error:
        return "error"
    return "clean"


def safe_upload(name: str, data: bytes) -> bool:
    remaining = 50 * 1024**2
    count = 1500

    def inspect(path, payload, depth):
        nonlocal remaining, count
        if (_BLOCKED.search(path.rstrip(". ")) or re.search(r"[\u202a-\u202e\u2066-\u2069]", path)
                or payload.startswith((b"MZ", b"\x7fELF", b"#!"))
                or scan_bytes(payload) != "clean"):
            return False
        if not payload.startswith(b"PK\x03\x04"):
            return True
        if depth >= 3:
            return False
        with zipfile.ZipFile(io.BytesIO(payload)) as archive:
            count -= len(archive.infolist())
            if count < 0:
                return False
            for entry in archive.infolist():
                member = entry.filename.replace("\\", "/")
                remaining -= entry.file_size
                if (remaining < 0 or member.startswith("/") or ".." in member.split("/") or ":" in member
                        or entry.flag_bits & 1 or (entry.external_attr >> 16) & 0o170000 == 0o120000
                        or entry.file_size > 20 * 1024**2 or entry.compress_type not in (0, 8)
                        or not inspect(member, archive.read(entry), depth + 1)):
                    return False
        return True

    try:
        return inspect(name, data, 0)
    except (zlib.error, ValueError, RuntimeError, OSError, zipfile.BadZipFile, EOFError, NotImplementedError):
        return False
