"""Linux metrics visible to the API, without credentials or host identifiers."""
import os
import shutil
import time
from pathlib import Path


def _cpu():
    ticks = list(map(int, Path("/proc/stat").read_text().splitlines()[0].split()[1:9]))
    return sum(ticks), ticks[3] + ticks[4]


def runtime_metrics():
    result = dict(cpu=None, cores=os.cpu_count(), memory=None, disk=None, uptime=None)
    try:
        total, idle = _cpu()
        time.sleep(0.15)
        end, free = _cpu()
        if end > total and 0 <= free - idle <= end - total:
            result["cpu"] = round(100 * (1 - (free - idle) / (end - total)), 1)
    except (OSError, ValueError, IndexError):
        pass
    try:
        fields = {line.split()[0]: int(line.split()[1]) * 1024
                  for line in Path("/proc/meminfo").read_text().splitlines()
                  if line.startswith(("MemTotal:", "MemAvailable:"))}
        total = fields["MemTotal:"]
        result["memory"] = [total - fields["MemAvailable:"], total]
    except (OSError, ValueError, KeyError, IndexError):
        pass
    try:
        disk = shutil.disk_usage("/")
        result["disk"] = [disk.used, disk.total]
    except OSError:
        pass
    try:
        result["uptime"] = int(float(Path("/proc/uptime").read_text().split()[0]))
    except (OSError, ValueError, IndexError):
        pass
    return result
