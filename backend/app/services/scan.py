EICAR_SIGNATURE = b"X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"


def scan_bytes(data: bytes) -> str:
    return "infected" if EICAR_SIGNATURE in data else "clean"
