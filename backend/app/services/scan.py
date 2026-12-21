EICAR_SIGNATURE = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"


def scan_bytes(data: bytes) -> str:
    return "infected" if EICAR_SIGNATURE in data else "clean"


def safe_upload(name: str, data: bytes) -> bool:
    import re
    import io
    import zipfile
    blocked = r"\.(exe|dll|com|cmd|bat|msi|msc|ps1|vbs|js|hta|lnk|scr|sh|docm|xlsm|pptm|jar)$|vbaproject\.bin$"
    if re.search(blocked, name.strip(". "), re.I) or data.startswith((b"MZ", b"\x7fELF", b"#!")):
        return False
    if scan_bytes(data) != "clean":
        return False
    if data.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(data)) as archive:
                entries = archive.infolist()
                if len(entries) > 1500 or sum(i.file_size for i in entries) > 50 * 1024**2:
                    return False
                for entry in entries:
                    path = entry.filename.replace("\\", "/")
                    if (path.startswith("/") or ".." in path.split("/") or ":" in path
                            or re.search(blocked, path.strip(". "), re.I) or entry.flag_bits & 1
                            or entry.file_size > 20 * 1024**2 or entry.compress_type not in (0, 8)):
                        return False
                    payload = archive.read(entry)
                    if payload.startswith((b"MZ", b"\x7fELF")) or scan_bytes(payload) != "clean":
                        return False
        except Exception:
            return False
    return True
