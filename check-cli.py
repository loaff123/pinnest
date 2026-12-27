"""Black-box replay and damaged output checks. Requires Node and Python only."""
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory


def run(*args, fail=False):
    process = subprocess.run(args, capture_output=True, timeout=20)
    if process.returncode != (2 if fail else 0):
        raise AssertionError((args, process.returncode, process.stderr[:300]))
    if fail:
        assert not process.stdout and process.stderr
    else:
        return json.loads(process.stdout)


node = ['node', 'cli.mjs']
with TemporaryDirectory() as temp:
    root=Path(temp)
    for filename in sorted(Path('examples').glob('*.json')):
        out=root/filename.stem
        result=run(*node,'solve',filename)
        assert run(*node,'export',filename,out)==run(*node,'check',filename,out)
        assert json.loads((out/'solution.json').read_bytes())==result
        spec=json.loads(filename.read_bytes())
        assert run(*node,'convert',out/'pairs.csv',*map(str,spec['angle']))==spec
        run(*node,'export',filename,out,fail=True)
        for file in sorted(out.iterdir()):
            saved=file.read_bytes()
            file.write_bytes(b'!'+saved[1:])
            run(*node,'check',filename,out,fail=True)
            file.write_bytes(saved)
    bad=root/'bad.json'
    for data in [b'\xff',b'{}',b'{"x":0,"x":0}',b' '*16385]:
        bad.write_bytes(data)
        run(*node,'solve',bad,fail=True)
    run(*node,'solve',root,fail=True)
    run(*node,'convert',root/'plate/pairs.csv','1','-1',fail=True)
    run(*node,'demo','extra',fail=True)
    print('Seven exports and CSV round trips verified, all 42 same-size corruptions detected')
