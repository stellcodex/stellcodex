import json
import unittest
from runner import execute


def run(command, files=None):
    return execute(json.dumps(dict(files=files or {}, command=command)).encode())


class StudioTest(unittest.TestCase):
    def test_workspace(self):
        result = run('python src/test.py && touch marker', {'src/test.py': 'print(42)'})
        self.assertEqual(result, dict(code=0, output='42\n'))
        self.assertEqual(run('test ! -e marker && test ! -e src/test.py')['code'], 0)

    def test_limits(self):
        self.assertEqual(run('id -u; ls /sys/class/net'), dict(code=0, output='65534\nlo\n'))
        self.assertEqual(run('yes')['code'], 125)
        self.assertEqual(run('sleep 30')['code'], 124)


if __name__ == '__main__':
    unittest.main()
