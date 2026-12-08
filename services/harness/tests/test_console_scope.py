"""Gateway integration: member identity is checked before native capability selection."""
import asyncio
from types import SimpleNamespace

from aiohttp import ClientSession, WSMsgType, web
from aiohttp.test_utils import TestServer

from aifix_harness.console import ConsoleGateway
from aifix_harness.console_scope import Mount


def test_consultation_route_requires_an_asset():
    assert Mount.parse('/harness-native/project/consult/') is None
    assert Mount.parse('/harness-native/project/consult/model/api/session/list') == Mount(
        'project', 'consult', 'model', '/api/session/list')


def test_shared_consult_and_admin_browser_capabilities():
    async def scenario():
        current = {'username': 'visitor', 'projectRole': 'VIEWER', 'canWrite': False, 'admin': False}
        async def authorize(request):
            assert request.headers.get('Cookie') == 'SESSION=test'
            if request.query['projectId'] != 'p':
                raise web.HTTPForbidden()
            asset = request.query.get('assetId')
            if asset not in (None, 'a'):
                raise web.HTTPNotFound()
            return web.json_response({'data': dict(current, projectId='p', assetId=asset,
                                                   assetVersionId='v' if asset else None)})
        async def native(request):
            assert 'Cookie' not in request.headers
            if request.path.endswith('.mux'):
                ws = web.WebSocketResponse()
                await ws.prepare(request)
                async for message in ws:
                    await ws.send_str(message.data)
                return ws
            return web.Response(text=request.headers['X-Test-Role'])
        java, upstream = web.Application(), web.Application()
        java.router.add_get('/api/v1/agent/console/access', authorize)
        upstream.router.add_route('*', '/{tail:.*}', native)
        async with TestServer(java) as server, TestServer(upstream) as native_server, ClientSession() as client:
            class Pool:
                async def get(self, identity, mode):
                    return SimpleNamespace(origin=str(native_server.make_url('')).rstrip('/'), ready=True,
                                           headers=lambda i, m: {'X-Test-Role': f"{i['projectRole']}:{m}"})
            gw = ConsoleGateway(str(server.make_url('')).rstrip('/'), None, client, Pool())
            app = web.Application()
            app.router.add_route('*', '/{tail:.*}', gw.handle)
            headers = {'Host': 'localhost:3000', 'Origin': 'http://localhost:3000', 'Cookie': 'SESSION=test; other=private'}
            async with TestServer(app) as service:
                base = '/harness-native/p/'
                for path, method, status in [('shared/', 'GET', 200), ('admin/', 'GET', 403),
                    ('shared/api/session/prompt', 'POST', 403), ('consult/a/api/session/prompt', 'POST', 200),
                    ('consult/another/', 'GET', 403), ('consult/a/api/settings/set', 'POST', 403)]:
                    async with client.request(method, service.make_url(base + path), headers=headers) as res:
                        assert res.status == status, path
                current.update(projectRole='EDITOR', canWrite=True)
                async with client.post(service.make_url(base + 'shared/api/session/prompt'), headers=headers) as res:
                    assert await res.text() == 'EDITOR:shared'
                ws = await client.ws_connect(service.make_url(base+'shared/api/remote.mux'), headers=headers)
                await ws.send_str('one')
                assert (await ws.receive()).data == 'one'
                current.update(projectRole='VIEWER', canWrite=False)
                await ws.send_str('two')
                assert (await ws.receive(timeout=7)).type in (WSMsgType.CLOSE,WSMsgType.CLOSED)
                await ws.close()
    asyncio.run(scenario())
