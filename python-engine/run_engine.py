import sys
import json
from voterslip_engine.rpc import handle_request

def main():
    sys.stdin.reconfigure(encoding='utf-8')
    sys.stdout.reconfigure(encoding='utf-8')
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get('id')
            method = req.get('method', '')
            params = req.get('params', {}) or {}
            result = handle_request(method, params)
            resp = {'id': req_id, 'result': result}
        except Exception as e:
            resp = {'id': req_id, 'error': str(e)}
        sys.stdout.write(json.dumps(resp, ensure_ascii=False) + '\n')
        sys.stdout.flush()

if __name__ == '__main__':
    main()
