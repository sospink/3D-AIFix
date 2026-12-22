"""Project-native mounts and Java-session authorization for the original web client."""
import json
import re
from dataclasses import dataclass
from http.cookies import CookieError, SimpleCookie

from aiohttp import ClientError, ClientTimeout, web

ID = r'[A-Za-z0-9_-]{1,64}'
MOUNT = re.compile(rf'^/harness-native/(?P<project>{ID})/(?:(?P<mode>shared|admin)|consult/(?P<asset>{ID}))(?P<path>/.*)$')


@dataclass(frozen=True)
class Mount:
    project: str
    mode: str
    asset: str | None
    path: str

    @classmethod
    def parse(cls, path):
        match = MOUNT.fullmatch(path)
        if match:
            return cls(match['project'], match['mode'] or 'consult', match['asset'], match['path'])
        return None


def session_cookie(header):
    if not header or len(header) > 16384:
        raise web.HTTPUnauthorized()
    cookies = SimpleCookie()
    try:
        cookies.load(header)
    except CookieError:
        raise web.HTTPUnauthorized() from None
    if 'SESSION' not in cookies:
        raise web.HTTPUnauthorized()
    return cookies['SESSION'].OutputString()


async def scope_identity(http, java_url, mount, cookie):
    params = {'projectId': mount.project}
    if mount.asset:
        params['assetId'] = mount.asset
    try:
        async with http.get(java_url + '/api/v1/agent/console/access', params=params,
                            headers={'Cookie': session_cookie(cookie)}, allow_redirects=False,
                            timeout=ClientTimeout(total=5)) as response:
            if response.status == 401:
                raise web.HTTPUnauthorized()
            if response.status in (400, 403, 404):
                raise web.HTTPForbidden()
            if response.status != 200:
                raise web.HTTPServiceUnavailable()
            # Streaming bodies may arrive in several reads. Never accept a partial authorization.
            data = bytearray()
            async for chunk in response.content.iter_chunked(8192):
                data.extend(chunk)
                if len(data) > 1024 * 1024:
                    raise web.HTTPServiceUnavailable()
            identity = json.loads(data)['data']
    except (ClientError, TimeoutError, ValueError, KeyError, TypeError):
        raise web.HTTPServiceUnavailable() from None
    if (identity.get('projectId') != mount.project or not identity.get('username')
            or type(identity.get('admin')) is not bool or type(identity.get('canWrite')) is not bool
            or identity.get('projectRole') not in ('ADMIN','OWNER','EDITOR','REVIEWER','VIEWER')
            or (mount.mode == 'admin' and not identity['admin'])
            or (mount.asset and (identity.get('assetId') != mount.asset or not identity.get('assetVersionId')))):
        raise web.HTTPForbidden()
    return identity


def binding(identity):
    return tuple(identity.get(key) for key in ('username','projectId','projectRole','admin','canWrite','assetId','assetVersionId'))
