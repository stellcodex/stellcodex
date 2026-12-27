"""Bounded parser subprocess, fixture-only; OS seccomp denies creation/use of network sockets."""
import ctypes
import ctypes.util
import errno
import io
import json
import os
import resource
import socket
import sys

def restrict():
    # Fail before parsing if kernel filter cannot install; allow pipes/files,
    # deny networking and process creation. Not a full filesystem sandbox.
    lib=ctypes.CDLL("libseccomp.so.2")
    lib.seccomp_init.argtypes=[ctypes.c_uint32];lib.seccomp_init.restype=ctypes.c_void_p
    lib.seccomp_syscall_resolve_name.argtypes=[ctypes.c_char_p];lib.seccomp_syscall_resolve_name.restype=ctypes.c_int
    lib.seccomp_rule_add.argtypes=[ctypes.c_void_p,ctypes.c_uint32,ctypes.c_int,ctypes.c_uint];lib.seccomp_rule_add.restype=ctypes.c_int
    lib.seccomp_load.argtypes=[ctypes.c_void_p];lib.seccomp_load.restype=ctypes.c_int
    lib.seccomp_release.argtypes=[ctypes.c_void_p]
    ctx=lib.seccomp_init(0x7fff0000)
    if not ctx: raise RuntimeError("seccomp init failed")
    try:
        for name in ("socket","socketpair","connect","accept","accept4","bind","listen","sendto","sendmsg","recvfrom","recvmsg","execve","execveat","fork","vfork","clone","clone3"):
            number=lib.seccomp_syscall_resolve_name(name.encode())
            if number>=0 and lib.seccomp_rule_add(ctx,0x00050000|errno.EPERM,number,0)!=0:
                raise RuntimeError("seccomp rule failed")
        if lib.seccomp_load(ctx)!=0: raise RuntimeError("seccomp load failed")
    finally:lib.seccomp_release(ctx)
    resource.setrlimit(resource.RLIMIT_CPU,(3,3))
    resource.setrlimit(resource.RLIMIT_AS,(1024*1024*1024,1024*1024*1024))
    resource.setrlimit(resource.RLIMIT_NOFILE,(64,64))
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    for family in (socket.AF_INET,socket.AF_INET6,socket.AF_UNIX):
        try:s=socket.socket(family,socket.SOCK_STREAM)
        except PermissionError: continue
        else:s.close();raise RuntimeError("network socket unexpectedly allowed")

def pdf(data):
    from pypdf import PdfReader
    reader=PdfReader(io.BytesIO(data),strict=True)
    if reader.is_encrypted or not 1<=len(reader.pages)<=25: return False
    blocked={"/OpenAction","/AA","/JavaScript","/JS","/Launch","/EmbeddedFiles","/RichMedia","/XFA","/AcroForm","/Annots"}
    seen=set();count=0
    def walk(obj,depth=0):
        nonlocal count
        from pypdf.generic import IndirectObject,DictionaryObject,ArrayObject
        count+=1
        if depth>32 or count>5000: raise ValueError("object limit")
        if isinstance(obj,IndirectObject):
            k=(obj.idnum,obj.generation)
            if k in seen:return True
            seen.add(k)
            return walk(obj.get_object(),depth+1)
        if isinstance(obj,DictionaryObject):
            if blocked.intersection(obj.keys()):return False
            if str(obj.get("/S","")) in {"/JavaScript","/Launch","/GoToR","/SubmitForm","/URI"}:return False
            return all(walk(v,depth+1) for v in obj.values())
        if isinstance(obj,ArrayObject):return all(walk(v,depth+1) for v in obj)
        return True
    return walk(reader.trailer)

def dxf(data):
    import ezdxf
    doc=ezdxf.read(io.StringIO(data.decode("utf-8",errors="strict")))
    if doc.audit().has_errors:return False
    entities=list(doc.modelspace())
    if not 1<=len(entities)<=10000:return False
    if any(e.dxftype() not in {"LINE","CIRCLE","ARC","LWPOLYLINE","POINT"} for e in entities):return False
    for block in doc.blocks:
        if block.block.is_xref:return False
    return True

def main():
    try:
        mode=sys.argv[1]
        # Load modules before the filter; all untrusted parsing occurs after.
        if mode=="pdf":import pypdf
        elif mode=="dxf":import ezdxf
        elif mode!="probe":return 2
        restrict()
        data=sys.stdin.buffer.read(1024*1024+1)
        ok=len(data)<=1024*1024 and bool(data) and (pdf(data) if mode=="pdf" else dxf(data) if mode=="dxf" else True)
        print(json.dumps({"status":"PASS" if ok else "REJECT","os_socket_block":True}))
        return 0 if ok else 3
    except Exception:
        print(json.dumps({"status":"REJECT","reason":"parser_or_isolation_failed"}))
        return 3
if __name__=="__main__":sys.exit(main())
