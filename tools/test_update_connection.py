"""Exercise the local TEST listener and bounded metadata lookups, without live data."""
import ast
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import threading
import unittest
from unittest.mock import patch, MagicMock
from urllib.request import urlopen

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'app'))
import updater

class QuietHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200);self.end_headers();self.wfile.write(b'ok')
    def log_message(self,*args):pass

class UpdateConnectionTests(unittest.TestCase):
    def server_scope(self,port):
        tree=ast.parse((ROOT/'app/app_part3.py').read_text(encoding='utf-8'))
        nodes=[n for n in tree.body if isinstance(n,(ast.FunctionDef,ast.ClassDef)) and n.name in ('AtelierTestHTTPServer','make_server')]
        scope={'ThreadingHTTPServer':ThreadingHTTPServer,'HOST':'127.0.0.1','PORT':port,'Handler':QuietHandler}
        exec(compile(ast.Module(body=nodes,type_ignores=[]),'listener-fixture','exec'),scope)
        return scope

    def test_test_listener_queues_startup_burst_and_serves_every_request(self):
        scope=self.server_scope(8876)
        factory=scope['AtelierTestHTTPServer']
        # Bind an OS-assigned port instead of the real TEST installation.
        with factory(('127.0.0.1',0),QuietHandler) as server:
            self.assertEqual(server.request_queue_size,64)
            worker=threading.Thread(target=server.serve_forever,daemon=True);worker.start()
            gate=threading.Barrier(32)
            def read(_):
                gate.wait(timeout=10)
                with urlopen('http://127.0.0.1:'+str(server.server_port),timeout=10) as response:return response.read()
            try:
                with ThreadPoolExecutor(max_workers=32) as pool:self.assertEqual(list(pool.map(read,range(32))),[b'ok']*32)
            finally:server.shutdown();worker.join(timeout=3)

    def test_nathan_uses_original_listener(self):
        scope=self.server_scope(8877)
        with patch.dict(scope,{'ThreadingHTTPServer':MagicMock(return_value='original')}):
            self.assertEqual(scope['make_server'](None),('original',8877))

    def test_metadata_fallbacks_have_short_timeouts(self):
        with patch.object(updater,'_selected_branch',return_value=updater.CANDIDATE_BRANCH),patch.object(updater,'_get',side_effect=TimeoutError('offline')) as get,patch.object(updater.shutil,'which',return_value='git'),patch.object(updater.subprocess,'check_output',return_value='a'*40+' refs/heads/test') as git:
            self.assertEqual(updater._latest_revision(),'a'*40)
            self.assertEqual(len(get.call_args_list),2)
            self.assertTrue(all(call.kwargs=={'timeout':8} for call in get.call_args_list))
            self.assertEqual(git.call_args.kwargs['timeout'],10)

    def test_payload_download_retains_longer_timeout(self):
        response=MagicMock();response.__enter__.return_value.read.return_value=b'ok'
        with patch.object(updater,'urlopen',return_value=response) as open_url:
            self.assertEqual(updater._get('https://example.test/fixture'),b'ok')
            self.assertEqual(open_url.call_args.kwargs['timeout'],60)
            updater._get('https://example.test/metadata',200000,timeout=8)
            self.assertEqual(open_url.call_args.kwargs['timeout'],8)

if __name__=='__main__':unittest.main()
