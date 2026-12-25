"""Synthetic-only native STEP and display mesh acceptance (no AWS or DB)."""
import gzip
import math
import struct
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent


def stl_info(data):
    if len(data) < 84:
        raise ValueError("Missing STL header")
    count, = struct.unpack_from("<I", data, 80)
    if not count or len(data) != 84 + 50 * count:
        raise ValueError("Invalid triangle count")
    mins, maxs = [math.inf] * 3, [-math.inf] * 3
    for i in range(count):
        coords = struct.unpack_from("<9f", data, 96 + 50 * i)
        for j, value in enumerate(coords):
            if not math.isfinite(value):
                raise ValueError("Nonfinite vertex")
            axis = j % 3
            mins[axis] = min(mins[axis], value)
            maxs[axis] = max(maxs[axis], value)
    return count, tuple(mins), tuple(maxs)


def triangle(vertices):
    return struct.pack("<12fH", 0, 0, 1, *vertices, 0)


def grid(n):
    data = bytearray(80) + struct.pack("<I", 2 * n * n)
    for x in range(n):
        for y in range(n):
            data.extend(triangle((x, y, 0, x+1, y, 0, x+1, y+1, 0)))
            data.extend(triangle((x, y, 0, x+1, y+1, 0, x, y+1, 0)))
    return bytes(data)


class SimplifyContract(unittest.TestCase):
    def simplify(self, mesh):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "in.stl"
            path.write_bytes(mesh)
            return subprocess.check_output(
                ["node", str(HERE / "simplify.cjs"), str(path)], timeout=12
            )

    def test_small_mesh_preserved(self):
        data = grid(2)
        self.assertEqual(self.simplify(data), data)

    def test_large_mesh_bounded_and_extents_preserved(self):
        original = grid(201)
        result = self.simplify(original)
        count, low, high = stl_info(result)
        self.assertLessEqual(count, 80000)
        self.assertLess(count, stl_info(original)[0])
        self.assertEqual((low, high), ((0., 0., 0.), (201., 201., 0.)))


class NativeContract(unittest.TestCase):
    def test_box_raw_and_gzip_in_mm_and_inch(self):
        from OCP.BRepPrimAPI import BRepPrimAPI_MakeBox
        from OCP.IFSelect import IFSelect_RetDone
        from OCP.Interface import Interface_Static
        from OCP.STEPControl import STEPControl_AsIs, STEPControl_Writer

        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source = root / "box.step"
            for unit in ("MM", "INCH"):
                # Initialize the STEP controller before selecting its export unit.
                writer = STEPControl_Writer()
                previous = Interface_Static.CVal_s("write.step.unit")
                try:
                    self.assertTrue(Interface_Static.SetCVal_s("write.step.unit", unit))
                    self.assertEqual(writer.Transfer(BRepPrimAPI_MakeBox(40, 20, 4).Shape(), STEPControl_AsIs), IFSelect_RetDone)
                    self.assertEqual(writer.Write(str(source)), IFSelect_RetDone)
                finally:
                    Interface_Static.SetCVal_s("write.step.unit", previous)
                raw = source.read_bytes()
                if unit == "INCH":
                    self.assertIn(b"INCH", raw.upper())
                else:
                    self.assertIn(b".MILLI.,.METRE.", raw.upper().replace(b" ", b""))
                # The STEP writer emits the source numeric coordinates in the selected unit.
                self.assertIn(b"(40.,0.,0.)", raw)
                scale = 25.4 if unit == "INCH" else 1.0
                expected_bounds = (0., 0., 0., 40. * scale, 20. * scale, 4. * scale)
                for pack, payload in (("raw", raw), ("gzip", gzip.compress(raw))):
                    with self.subTest(unit=unit, pack=pack):
                        out = root / (unit + pack + ".stl")
                        subprocess.run(
                            [sys.executable, str(HERE / "native.py"), pack, str(root / "in.step"), str(out)],
                            input=payload, timeout=88, check=True, stdout=subprocess.DEVNULL,
                        )
                        count, low, high = stl_info(out.read_bytes())
                        self.assertGreater(count, 0)
                        for observed, expected in zip(low + high, expected_bounds):
                            self.assertAlmostEqual(observed, expected, places=4)


if __name__ == "__main__":
    unittest.main()
