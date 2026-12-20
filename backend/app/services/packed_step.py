"""Stream one bounded gzip member and validate the actual STEP bytes."""
import zlib

from app.services.scan import EICAR_SIGNATURE, scan_bytes

MAX_SOURCE = 128 * 1024**2
MAX_PACKED = 20 * 1024**2


def unpack(data):
    inflater = zlib.decompressobj(31)
    total = 0
    try:
        for start in range(0, len(data), 65536):
            chunk = data[start:start + 65536]
            while chunk:
                block = inflater.decompress(chunk, 256 * 1024)
                total += len(block)
                if total > MAX_SOURCE or inflater.unused_data:
                    raise ValueError("Unexpected STEP archive size")
                if block:
                    yield block
                chunk = inflater.unconsumed_tail
    except zlib.error as error:
        raise ValueError("Corrupt STEP archive") from error
    if not inflater.eof:
        raise ValueError("Incomplete STEP archive")


def inspect_step(data):
    if len(data) > MAX_PACKED:
        raise ValueError("Compressed STEP too large")
    size = 0
    head = tail = b""
    for block in unpack(data):
        size += len(block)
        if len(head) < 8192:
            head = (head + block)[:8192]
        if scan_bytes(tail[-len(EICAR_SIGNATURE):] + block) != "clean":
            raise ValueError("Scan failed")
        tail = (tail + block)[-4096:]
    if not head.lstrip().startswith(b"ISO-10303-21;") or b"END-ISO-10303-21;" not in tail:
        raise ValueError("Invalid STEP envelope")
    return size, head
