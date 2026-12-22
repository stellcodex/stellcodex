import io
import unittest
import zipfile
from app.services.scan import safe_upload, EICAR_SIGNATURE


def pack(name, content):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as archive:
        archive.writestr(name, content)
    return stream.getvalue()


class UploadGuard(unittest.TestCase):
    def test_nested(self):
        self.assertFalse(safe_upload("sample.zip", pack("inner.zip", pack("note.txt", EICAR_SIGNATURE))))
        self.assertTrue(safe_upload("sample.zip", pack("inner.zip", pack("note.txt", b"normal"))))

    def test_rules(self):
        self.assertFalse(safe_upload("test.txt", b"Document_Open WScript.Shell"))
        self.assertTrue(safe_upload("test.txt", b"Document_Open"))

    def test_unsafe_path(self):
        self.assertFalse(safe_upload("sample.zip", pack("../outside.txt", b"normal")))
