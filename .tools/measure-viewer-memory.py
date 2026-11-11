
"""Sample working set and private commit for a Windows process and its descendants."""
import ctypes as c
from ctypes import wintypes as w
import json
import sys
import threading
import time

k = c.WinDLL("kernel32", use_last_error=True)
p = c.WinDLL("psapi", use_last_error=True)

class Entry(c.Structure):
    _fields_ = [
        ("size", w.DWORD), ("usage", w.DWORD), ("pid", w.DWORD),
        ("heap", c.c_size_t), ("module", w.DWORD), ("threads", w.DWORD),
        ("parent", w.DWORD), ("priority", w.LONG), ("flags", w.DWORD),
        ("exe", w.WCHAR * 260),
    ]

class Memory(c.Structure):
    _fields_ = [("size", w.DWORD), ("faults", w.DWORD)] + [
        (name, c.c_size_t) for name in (
            "peak_working", "working", "peak_paged_pool", "paged_pool",
            "peak_nonpaged_pool", "nonpaged_pool", "commit", "peak_commit", "private",
        )
    ]

k.CreateToolhelp32Snapshot.argtypes = [w.DWORD, w.DWORD]
k.CreateToolhelp32Snapshot.restype = w.HANDLE
for method in [k.Process32FirstW, k.Process32NextW]:
    method.argtypes = [w.HANDLE, c.POINTER(Entry)]
    method.restype = w.BOOL
k.OpenProcess.argtypes = [w.DWORD, w.BOOL, w.DWORD]
k.OpenProcess.restype = w.HANDLE
k.CloseHandle.argtypes = [w.HANDLE]
p.GetProcessMemoryInfo.argtypes = [w.HANDLE, c.POINTER(Memory), w.DWORD]
p.GetProcessMemoryInfo.restype = w.BOOL

def sample(pid):
    snapshot = k.CreateToolhelp32Snapshot(2, 0)
    if snapshot == w.HANDLE(-1).value:
        raise c.WinError(c.get_last_error())
    parents = {}
    try:
        entry = Entry(size=c.sizeof(Entry))
        ok = k.Process32FirstW(snapshot, c.byref(entry))
        while ok:
            parents[entry.pid] = entry.parent
            ok = k.Process32NextW(snapshot, c.byref(entry))
    finally:
        k.CloseHandle(snapshot)
    pids = {pid}
    while not (children := {child for child, parent in parents.items() if parent in pids}) <= pids:
        pids |= children
    result = {"working": 0, "private": 0, "appPrivate": 0, "processes": 0}
    for child in pids:
        handle = k.OpenProcess(0x0410, False, child)
        if not handle:
            continue
        try:
            mem = Memory(size=c.sizeof(Memory))
            if p.GetProcessMemoryInfo(handle, c.byref(mem), mem.size):
                result["working"] += mem.working
                result["private"] += mem.private
                result["processes"] += 1
                if child == pid:
                    result["appPrivate"] = mem.private
        finally:
            k.CloseHandle(handle)
    return result

pid = int(sys.argv[1])
stop = threading.Event()
rows = [sample(pid)]
print("ready", flush=True)

def collect():
    while not stop.wait(.020):
        rows.append(sample(pid))

thread = threading.Thread(target=collect)
thread.start()
sys.stdin.readline()
stop.set()
thread.join()
rows.append(sample(pid))
print(json.dumps({
    "idle": rows[0],
    "peak": {key: max(row[key] for row in rows) for key in rows[0]},
    "samples": len(rows),
}), flush=True)

