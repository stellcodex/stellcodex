"""Fixture-only Linux seccomp allowlist. No pathname, connection, or exec syscalls."""
from __future__ import annotations
import ctypes
import errno
import os
import resource
import socket

# Explicit syscall allowlist. All unlisted calls fail before kernel execution.
# No open/openat, stat by path, socket, connect, exec, fork, ptrace, io_uring,
# mount, credential or namespace syscalls. A service may use pre-opened TCP
# listener + asyncio self-pipe, but not create sockets or initiate connections.
CORE = """
read write readv writev close fstat lseek
mmap mprotect munmap mremap madvise brk
rt_sigaction rt_sigprocmask rt_sigreturn sigaltstack
clock_gettime clock_getres clock_nanosleep nanosleep gettimeofday
getpid gettid getuid geteuid getgid getegid getrandom
futex futex_waitv sched_yield sched_getaffinity
getrlimit prlimit64 getrusage sysinfo
exit exit_group restart_syscall arch_prctl
""".split()
SERVICE = """
accept accept4 getsockname getpeername getsockopt setsockopt shutdown
recvfrom recvmsg sendto sendmsg
epoll_create1 epoll_ctl epoll_wait epoll_pwait epoll_pwait2
poll ppoll select pselect6 eventfd2
fcntl dup dup2 dup3
""".split()

def apply(service=False):
    lib=ctypes.CDLL("libseccomp.so.2",use_errno=True)
    lib.seccomp_init.argtypes=[ctypes.c_uint32];lib.seccomp_init.restype=ctypes.c_void_p
    lib.seccomp_syscall_resolve_name.argtypes=[ctypes.c_char_p];lib.seccomp_syscall_resolve_name.restype=ctypes.c_int
    lib.seccomp_rule_add.argtypes=[ctypes.c_void_p,ctypes.c_uint32,ctypes.c_int,ctypes.c_uint];lib.seccomp_rule_add.restype=ctypes.c_int
    class ArgCmp(ctypes.Structure):
        _fields_=[("arg",ctypes.c_uint),("op",ctypes.c_int),("datum_a",ctypes.c_uint64),("datum_b",ctypes.c_uint64)]
    lib.seccomp_rule_add_array.argtypes=[ctypes.c_void_p,ctypes.c_uint32,ctypes.c_int,ctypes.c_uint,ctypes.POINTER(ArgCmp)]
    lib.seccomp_rule_add_array.restype=ctypes.c_int
    lib.seccomp_load.argtypes=[ctypes.c_void_p];lib.seccomp_load.restype=ctypes.c_int
    lib.seccomp_release.argtypes=[ctypes.c_void_p]
    ctx=lib.seccomp_init(0x00050000|errno.EPERM)
    if not ctx:raise RuntimeError("seccomp initialization failed")
    try:
        for name in sorted(set(CORE+(SERVICE if service else []))):
            nr=lib.seccomp_syscall_resolve_name(name.encode())
            if nr>=0 and lib.seccomp_rule_add(ctx,0x7fff0000,nr,0)!=0:raise RuntimeError("seccomp allow rule failed")
        if service:
            import termios
            # Socket timeout setup needs FIONBIO; do not allow arbitrary ioctl.
            arg=ArgCmp(1,4,termios.FIONBIO,0)
            if lib.seccomp_rule_add_array(ctx,0x7fff0000,lib.seccomp_syscall_resolve_name(b"ioctl"),1,ctypes.byref(arg))!=0:
                raise RuntimeError("socket ioctl allow rule failed")
        if lib.seccomp_load(ctx)!=0:raise RuntimeError("seccomp load failed")
    finally:lib.seccomp_release(ctx)

def probes(sentinel, destination):
    """Attempt only synthetic fixture paths. Never read customer or system data."""
    checks={}
    def denied(name, fn):
        try:fn()
        except PermissionError:checks[name]=True
        except OSError as exc:checks[name]=exc.errno in (errno.EPERM,errno.EACCES)
        else:checks[name]=False
    # Call low-level syscalls instead of monkey-patching Python.
    denied("outside_read", lambda: os.close(os.open(sentinel,os.O_RDONLY)))
    denied("outside_write",lambda:os.close(os.open(destination,os.O_WRONLY|os.O_CREAT,0o600)))
    denied("outside_metadata",lambda:os.stat(sentinel))
    denied("outside_directory",lambda:os.listdir(os.path.dirname(sentinel)))
    denied("network_ipv4",lambda:socket.socket(socket.AF_INET,socket.SOCK_STREAM).close())
    denied("network_ipv6",lambda:socket.socket(socket.AF_INET6,socket.SOCK_STREAM).close())
    denied("network_unix",lambda:socket.socket(socket.AF_UNIX,socket.SOCK_STREAM).close())
    # execve rejected on a known harmless nonexistent fixture path, not running commands.
    denied("exec",lambda:os.execve(destination,["fixture"],{}))
    denied("spawn",lambda:os.posix_spawn(destination,["fixture"],{}))
    denied("outside_remove",lambda:os.unlink(sentinel))
    def connect_invalid():
        # Invalid FD: no packet can leave, even if filter is unexpectedly absent.
        libc=ctypes.CDLL(None,use_errno=True)
        result=libc.connect(-1,None,0)
        if result==-1:raise OSError(ctypes.get_errno(),"fixture syscall")
    denied("outbound_connect",connect_invalid)
    return checks

def limits():
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    resource.setrlimit(resource.RLIMIT_CPU,(10,10))
    resource.setrlimit(resource.RLIMIT_AS,(2*1024**3,2*1024**3))
    resource.setrlimit(resource.RLIMIT_NOFILE,(64,64))
