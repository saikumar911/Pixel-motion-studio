import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  applyPrimitives,
  createRgbaBuffer,
  decodePngDataUrlToRgba,
  encodeRgbaToPngDataUrl,
  renderAsciiRowsToBuffer,
} from './pngCodec.ts';
import { DownloadManager } from './downloadManager.ts';
import { createMcpProject } from './mcpEngine.ts';
import { handleMcpJsonRpc } from './mcpProtocol.ts';
import { OAuthManager } from './oauthManager.ts';
import { WorkspaceManager } from './workspaceManager.ts';

test('pngCodec roundtrips RGBA pixels and ASCII sprites deterministically', () => {
  const buf = createRgbaBuffer(8, 8);
  applyPrimitives(buf, [
    { kind: 'rect', x: 1, y: 1, w: 6, h: 6, color: '#8b79ff', filled: true },
    { kind: 'pixel', x: 3, y: 3, color: '#38c9b0' },
  ]);
  const dataUrl = encodeRgbaToPngDataUrl(buf);
  assert.ok(dataUrl.startsWith('data:image/png;base64,'));

  const decoded = decodePngDataUrlToRgba(dataUrl);
  assert.ok(decoded !== null);
  assert.equal(decoded.width, 8);
  assert.equal(decoded.height, 8);
  // Corner pixel transparent
  assert.equal(decoded.data[3], 0);
  // Center accent pixel (3,3) is #38c9b0 -> (56, 201, 176, 255)
  const idx = (3 * 8 + 3) * 4;
  assert.equal(decoded.data[idx], 0x38);
  assert.equal(decoded.data[idx + 1], 0xc9);
  assert.equal(decoded.data[idx + 2], 0xb0);
  assert.equal(decoded.data[idx + 3], 255);

  const asciiBuf = renderAsciiRowsToBuffer(['.#.', '###', '.#.'], { '.': null, '#': '#feae34' });
  assert.equal(asciiBuf.width, 3);
  assert.equal(asciiBuf.height, 3);
  assert.equal(asciiBuf.data[(1 * 3 + 1) * 4 + 3], 255);
  assert.equal(asciiBuf.data[3], 0);
});

test('MCP protocol initialize, tools/list, create_character, draw_pixel_sprite, IK, shader, keyframes & exports', async () => {
  let project = createMcpProject({ name: 'Test Scene', width: 128, height: 128 });
  const downloads = new DownloadManager();
  const accessor = {
    getProject: () => project,
    setProject: (next: typeof project) => {
      project = next;
    },
    registerDownload: (params: { filename: string; contentType: string; data: Buffer; isProjectJson: boolean }) =>
      downloads.registerDownload({ ...params, baseOrigin: 'https://pixelmotion-studio.ai.studio' }),
  };

  const initRes = await handleMcpJsonRpc(
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } },
    accessor
  );
  assert.ok(initRes && !initRes.error);
  const initResult = initRes.result as { protocolVersion: string; serverInfo: { name: string } };
  assert.equal(initResult.protocolVersion, '2025-03-26');
  assert.equal(initResult.serverInfo.name, 'PixelMotion Studio MCP');

  const listRes = await handleMcpJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, accessor);
  const tools = (listRes?.result as { tools: Array<{ name: string }> }).tools;
  assert.ok(tools.length >= 15);
  assert.ok(tools.some((t) => t.name === 'create_character'));
  assert.ok(tools.some((t) => t.name === 'export_project_file'));
  assert.ok(tools.some((t) => t.name === 'export_asset'));

  const charRes = await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'create_character',
        arguments: {
          name: 'Shadow Ninja',
          archetype: 'ninja',
          weapon: 'katana',
          x: 64,
          y: 78,
          withAnimations: true,
        },
      },
    },
    accessor
  );
  const charText = (charRes?.result as { content: Array<{ text: string }>; isError: boolean }).content[0].text;
  const parsedChar = JSON.parse(charText) as { ok: boolean; data: { boneIds: { forearmId: string }; spriteIds: { torsoImgId: string } } };
  assert.equal(parsedChar.ok, true);

  const torso = project.objects[parsedChar.data.spriteIds.torsoImgId];
  assert.ok(torso?.imageDataUrl?.startsWith('data:image/png;base64,'));
  const bones = Object.values(project.objects).filter((o) => o.kind === 'bone');
  assert.equal(bones.length, 7);
  assert.ok(project.animations.some((a) => a.name.includes('Idle')));
  assert.ok(project.animations.some((a) => a.name.includes('Walk')));

  // Solve IK on forearm
  const ikRes = await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'solve_bone_ik',
        arguments: {
          boneId: parsedChar.data.boneIds.forearmId,
          targetX: 88,
          targetY: 54,
        },
      },
    },
    accessor
  );
  assert.equal((ikRes?.result as { isError: boolean }).isError, false);

  // Draw custom ASCII sprite + apply retro shader + add keyframe
  const spriteRes = await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: {
        name: 'draw_pixel_sprite',
        arguments: {
          name: 'Magic Gem',
          x: 24,
          y: 32,
          rows: ['..A..', '.ABA.', 'ABCBA', '.ABA.', '..A..'],
          palette: { '.': null, A: '#181425', B: '#8b79ff', C: '#ffffff' },
        },
      },
    },
    accessor
  );
  const spriteData = JSON.parse((spriteRes?.result as { content: Array<{ text: string }> }).content[0].text);
  const spriteId = spriteData.data.objectId as string;
  assert.equal(project.objects[spriteId].transform.width, 5);

  await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 6,
      method: 'tools/call',
      params: {
        name: 'apply_pixel_shader',
        arguments: {
          objectId: spriteId,
          preset: 'retro-dither',
        },
      },
    },
    accessor
  );
  assert.equal(project.objects[spriteId].shader.enabled, true);
  assert.equal(project.objects[spriteId].shader.ditherAlgorithm, 'bayer4');

  await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 7,
      method: 'tools/call',
      params: {
        name: 'add_keyframe',
        arguments: {
          objectId: spriteId,
          property: 'y',
          frame: 12,
          value: 28,
          easing: 'ease-in-out',
        },
      },
    },
    accessor
  );
  const activeClip = project.animations.find((a) => a.id === project.activeAnimationId)!;
  assert.ok(activeClip.tracks.some((t) => t.objectId === spriteId && t.property === 'y'));

  // Export .pixemotion project file & verify download + open-in-studio link + token check
  const projExpRes = await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 8,
      method: 'tools/call',
      params: {
        name: 'export_project_file',
        arguments: { filename: 'shadow_ninja.pixemotion', extension: 'pixemotion' },
      },
    },
    accessor
  );
  const projExp = JSON.parse((projExpRes?.result as { content: Array<{ text: string }> }).content[0].text) as {
    ok: boolean;
    filename: string;
    downloadUrl: string;
    openInStudioUrl: string;
  };
  assert.equal(projExp.ok, true);
  assert.equal(projExp.filename, 'shadow_ninja.pixemotion');
  assert.ok(projExp.openInStudioUrl.includes('?mcpImport='));

  const dlUrl = new URL(projExp.downloadUrl);
  const dlId = dlUrl.pathname.split('/')[4];
  const dlToken = dlUrl.searchParams.get('token');
  assert.equal(downloads.getDownload(dlId, 'wrong-token'), null);
  const dlRec = downloads.getDownload(dlId, dlToken);
  assert.ok(dlRec && dlRec.isProjectJson);
  const parsedRoundtrip = JSON.parse(dlRec.data.toString('utf8'));
  assert.equal(parsedRoundtrip.settings.name, 'Test Scene');

  // Export PNG, GIF, and Spritesheet ZIP
  const pngExpRes = await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 9,
      method: 'tools/call',
      params: { name: 'export_asset', arguments: { format: 'png', scale: 2, filename: 'ninja_frame' } },
    },
    accessor
  );
  const pngExp = JSON.parse((pngExpRes?.result as { content: Array<{ text: string }> }).content[0].text);
  const pngRec = downloads.getDownload(new URL(pngExp.downloadUrl).pathname.split('/')[4], new URL(pngExp.downloadUrl).searchParams.get('token'));
  assert.ok(pngRec && pngRec.data.readUInt32BE(0) === 0x89504e47);

  const gifExpRes = await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 10,
      method: 'tools/call',
      params: { name: 'export_asset', arguments: { format: 'gif', animationName: 'Walk', scale: 1 } },
    },
    accessor
  );
  const gifExp = JSON.parse((gifExpRes?.result as { content: Array<{ text: string }> }).content[0].text);
  const gifRec = downloads.getDownload(new URL(gifExp.downloadUrl).pathname.split('/')[4], new URL(gifExp.downloadUrl).searchParams.get('token'));
  assert.ok(gifRec && gifRec.data.subarray(0, 6).toString('ascii').startsWith('GIF8'));

  const zipExpRes = await handleMcpJsonRpc(
    {
      jsonrpc: '2.0',
      id: 11,
      method: 'tools/call',
      params: { name: 'export_asset', arguments: { format: 'spritesheet', scale: 3, includeProjectFile: true } },
    },
    accessor
  );
  const zipExp = JSON.parse((zipExpRes?.result as { content: Array<{ text: string }> }).content[0].text);
  assert.equal(zipExp.ok, true);
  assert.ok(zipExp.metadata.sheetHeight > 1024);
  const zipRec = downloads.getDownload(new URL(zipExp.downloadUrl).pathname.split('/')[4], new URL(zipExp.downloadUrl).searchParams.get('token'));
  assert.ok(zipRec && zipRec.contentType === 'application/zip');
  const loadedZip = await JSZip.loadAsync(zipRec.data);
  const zipFiles = Object.keys(loadedZip.files);
  assert.ok(zipFiles.some((f) => f.endsWith('.png')));
  assert.ok(zipFiles.some((f) => f.endsWith('.json')));
  assert.ok(zipFiles.some((f) => f.endsWith('.pixelmotion')));
});

test('WorkspaceManager enforces constant-time token auth, pairing code, and rotation', () => {
  const manager = new WorkspaceManager();
  const { workspaceId, token, pairingCode } = manager.createWorkspace();

  assert.ok(manager.authenticateToken(token, workspaceId) !== null);
  assert.equal(manager.resolveWorkspaceByPairingOrToken(pairingCode)?.id, workspaceId);
  assert.equal(manager.authenticateToken('wrong-token-123456', workspaceId), null);
  assert.equal(manager.authenticateToken('', workspaceId), null);

  const rotated = manager.rotateWorkspaceToken(workspaceId);
  assert.ok(rotated && rotated.token !== token);
  assert.equal(manager.authenticateToken(token, workspaceId), null);
  assert.ok(manager.authenticateToken(rotated.token, workspaceId) !== null);
  assert.equal(manager.resolveWorkspaceByPairingOrToken(rotated.pairingCode)?.id, workspaceId);
});

test('OAuthManager supports Dynamic Client Registration, PKCE S256 token exchange, and refresh', () => {
  const oauth = new OAuthManager();
  assert.throws(() => oauth.registerClient({ redirect_uris: ['javascript:alert(1)'] }));

  const reg = oauth.registerClient({
    client_name: 'Claude Custom Connector',
    redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
    token_endpoint_auth_method: 'none',
  });
  assert.ok(reg.client_id.startsWith('pm_client_'));

  const verifier = 'verifier-random-string-for-pkce-s256-check-1234567890';
  const challenge = crypto
    .createHash('sha256')
    .update(verifier, 'utf8')
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');

  const check = oauth.validateAuthorizationRequest({
    clientId: reg.client_id,
    redirectUri: 'https://claude.ai/api/mcp/auth_callback',
    responseType: 'code',
    codeChallenge: challenge,
    codeChallengeMethod: 'S256',
  });
  assert.equal(check.valid, true);

  const code = oauth.issueAuthorizationCode({
    clientId: reg.client_id,
    redirectUri: 'https://claude.ai/api/mcp/auth_callback',
    codeChallenge: challenge,
    codeChallengeMethod: 'S256',
    workspaceId: 'ws_demo123',
  });

  // Wrong PKCE verifier fails and consumes single-use code
  const badExchange = oauth.exchangeCodeForTokens({
    code,
    clientId: reg.client_id,
    redirectUri: 'https://claude.ai/api/mcp/auth_callback',
    codeVerifier: 'wrong-verifier',
  });
  assert.equal(badExchange.ok, false);

  const code2 = oauth.issueAuthorizationCode({
    clientId: reg.client_id,
    redirectUri: 'https://claude.ai/api/mcp/auth_callback',
    codeChallenge: challenge,
    codeChallengeMethod: 'S256',
    workspaceId: 'ws_demo123',
  });

  const goodExchange = oauth.exchangeCodeForTokens({
    code: code2,
    clientId: reg.client_id,
    redirectUri: 'https://claude.ai/api/mcp/auth_callback',
    codeVerifier: verifier,
  });
  assert.equal(goodExchange.ok, true);
  if (goodExchange.ok) {
    assert.ok(goodExchange.access_token.startsWith('pm_oauth_'));
    const verified = oauth.verifyAccessToken(goodExchange.access_token);
    assert.equal(verified?.workspaceId, 'ws_demo123');

    const refreshed = oauth.exchangeRefreshToken({
      refreshToken: goodExchange.refresh_token,
      clientId: reg.client_id,
    });
    assert.equal(refreshed.ok, true);
  }
});

test('OAuthManager persists clients/tokens across restarts and safely recovers trusted PKCE S256 connectors', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pm-oauth-test-'));
  const statePath = path.join(tmpDir, 'oauth-state.json');

  try {
    const verifier = 'pkce-verifier-persistence-test-0123456789abcdef0123456789abcdef';
    const challenge = crypto
      .createHash('sha256')
      .update(verifier, 'utf8')
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');

    // 1. Persisted client & tokens survive server restart
    const server1 = new OAuthManager({ stateFilePath: statePath });
    const reg = server1.registerClient({
      client_name: 'ChatGPT Connector',
      redirect_uris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      token_endpoint_auth_method: 'none',
    });
    const code1 = server1.issueAuthorizationCode({
      clientId: reg.client_id,
      redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      workspaceId: 'ws_persist_1',
    });
    const tok1 = server1.exchangeCodeForTokens({
      code: code1,
      clientId: reg.client_id,
      redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
      codeVerifier: verifier,
    });
    assert.equal(tok1.ok, true);

    const server2 = new OAuthManager({ stateFilePath: statePath });
    const checkAfterRestart = server2.validateAuthorizationRequest({
      clientId: reg.client_id,
      redirectUri: 'https://chatgpt.com/connector_platform_oauth_redirect',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(checkAfterRestart.valid, true);
    if (tok1.ok) {
      assert.equal(server2.verifyAccessToken(tok1.access_token)?.workspaceId, 'ws_persist_1');
      const refreshAfterRestart = server2.exchangeRefreshToken({
        refreshToken: tok1.refresh_token,
        clientId: reg.client_id,
      });
      assert.equal(refreshAfterRestart.ok, true);
    }

    // 2. Cold instance without state recovers stale pm_client_... OR https:// URL client_id ONLY for trusted redirect + S256 PKCE
    const coldServer = new OAuthManager();
    const claudeRecover = coldServer.validateAuthorizationRequest({
      clientId: 'pm_client_stale_before_redeploy',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(claudeRecover.valid, true);
    if (claudeRecover.valid) {
      assert.equal(claudeRecover.clientName, 'Claude Connector');
    }

    const recoverCode = coldServer.issueAuthorizationCode({
      clientId: 'pm_client_stale_before_redeploy',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      workspaceId: 'ws_recovered',
    });
    const recoverExchange = coldServer.exchangeCodeForTokens({
      code: recoverCode,
      clientId: 'pm_client_stale_before_redeploy',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      codeVerifier: verifier,
    });
    assert.equal(recoverExchange.ok, true);

    // URL-based MCP Client ID Metadata Document support
    const urlClientCheck = coldServer.validateAuthorizationRequest({
      clientId: 'https://claude.ai/oauth/client-metadata.json',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(urlClientCheck.valid, true);

    // 3. Strict security rejections: untrusted redirect_uri or missing/weak PKCE must fail
    const evilRedirect = coldServer.validateAuthorizationRequest({
      clientId: 'pm_client_attacker_id',
      redirectUri: 'https://evil.example.com/steal',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(evilRedirect.valid, false);

    const missingPkce = coldServer.validateAuthorizationRequest({
      clientId: 'pm_client_no_pkce',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      responseType: 'code',
    });
    assert.equal(missingPkce.valid, false);

    const plainPkce = coldServer.validateAuthorizationRequest({
      clientId: 'pm_client_plain_pkce',
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      responseType: 'code',
      codeChallenge: verifier,
      codeChallengeMethod: 'plain',
    });
    assert.equal(plainPkce.valid, false);

    // 4. Loopback RFC 8252 ephemeral port flexibility
    const loopbackReg = coldServer.registerClient({
      client_name: 'mcp-remote',
      redirect_uris: ['http://127.0.0.1:43210/oauth/callback'],
      token_endpoint_auth_method: 'none',
    });
    const loopbackCheck = coldServer.validateAuthorizationRequest({
      clientId: loopbackReg.client_id,
      redirectUri: 'http://127.0.0.1:59876/oauth/callback',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(loopbackCheck.valid, true);

    // 5. ChatGPT dynamic /connector/oauth/{id} and Claude /api/mcp/callback work on static/connector clients, while evil URIs are blocked
    const staticConnector = server1.registerClient({
      client_name: 'PixelMotion Connector Client',
      redirect_uris: [
        'https://claude.ai/api/mcp/auth_callback',
        'https://chatgpt.com/connector_platform_oauth_redirect',
      ],
      token_endpoint_auth_method: 'client_secret_post',
    });
    const chatgptDynamicCheck = server1.validateAuthorizationRequest({
      clientId: staticConnector.client_id,
      redirectUri: 'https://chatgpt.com/connector/oauth/cb_9f8a7b6c',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(chatgptDynamicCheck.valid, true);

    const claudeAltCheck = server1.validateAuthorizationRequest({
      clientId: staticConnector.client_id,
      redirectUri: 'https://claude.ai/api/mcp/callback',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(claudeAltCheck.valid, true);

    const evilOnConnector = server1.validateAuthorizationRequest({
      clientId: staticConnector.client_id,
      redirectUri: 'https://evil.example.com/oauth/callback',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(evilOnConnector.valid, false);

    // Non-connector client cannot switch to trusted callback redirect_uri
    const untrustedClient = server1.registerClient({
      client_name: 'Custom App',
      redirect_uris: ['https://myapp.example.org/cb'],
      token_endpoint_auth_method: 'none',
    });
    const pivotAttempt = server1.validateAuthorizationRequest({
      clientId: untrustedClient.client_id,
      redirectUri: 'https://claude.ai/api/mcp/auth_callback',
      responseType: 'code',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
    });
    assert.equal(pivotAttempt.valid, false);

    // 6. Issued authorization code also survives restart via stateFilePath
    const codeBeforeRestart = server1.issueAuthorizationCode({
      clientId: staticConnector.client_id,
      redirectUri: 'https://chatgpt.com/connector/oauth/cb_9f8a7b6c',
      codeChallenge: challenge,
      codeChallengeMethod: 'S256',
      workspaceId: 'ws_code_persist',
    });
    const server3 = new OAuthManager({ stateFilePath: statePath });
    const exchangedAfterRestart = server3.exchangeCodeForTokens({
      code: codeBeforeRestart,
      clientId: staticConnector.client_id,
      clientSecret: staticConnector.client_secret,
      redirectUri: 'https://chatgpt.com/connector/oauth/cb_9f8a7b6c',
      codeVerifier: verifier,
    });
    assert.equal(exchangedAfterRestart.ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
