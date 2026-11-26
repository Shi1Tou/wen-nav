/**
 * NavBox 接口冒烟测试
 * 用法：先启动 dev-server.mjs，再执行  node scripts/smoke-test.mjs
 * 覆盖：健康检查 / 登录鉴权 / 私密过滤 / 书签增删改 / 分组排序 / 设置 / 导入导出 / 改密
 */

const BASE = process.env.BASE || 'http://localhost:8787';
let cookie = '';
let pass = 0, fail = 0;

function ok(name, cond, extra) {
  if (cond) { pass++; console.log('  ✅ ' + name); }
  else { fail++; console.log('  ❌ ' + name + (extra ? '  →  ' + extra : '')); }
}

async function call(path, opts) {
  const o = opts || {};
  const headers = { Accept: 'application/json' };
  if (cookie) headers.Cookie = cookie;
  if (o.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + path, {
    method: o.method || 'GET',
    headers,
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
    redirect: 'manual'
  });
  // 保存 cookie（登录/改密会重签）
  const sc = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  sc.forEach(c => {
    const kv = c.split(';')[0];
    if (kv.startsWith('navbox_token=')) cookie = kv;
    if (kv === 'navbox_token=') cookie = '';
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch (e) { data = text; }
  return { status: res.status, data };
}

console.log('\n=== NavBox 接口冒烟测试 ===\n目标：' + BASE + '\n');

/* ---------- 1. 健康检查 ---------- */
console.log('[1] 健康检查与 KV 绑定');
{
  const r = await call('/api/health');
  ok('GET /api/health 返回 200', r.status === 200, 'status=' + r.status);
  ok('KV 已绑定', r.data && r.data.kv === true);
}

/* ---------- 2. 前台数据 ---------- */
console.log('\n[2] 前台 bootstrap 与私密书签过滤');
{
  const r = await call('/api/bootstrap');
  ok('GET /api/bootstrap 返回 200', r.status === 200, 'status=' + r.status);
  ok('已注入默认分组', Array.isArray(r.data.groups) && r.data.groups.length > 0,
    JSON.stringify(r.data.groups));
  ok('已注入默认书签', Array.isArray(r.data.links) && r.data.links.length > 0);
  ok('未登录时 isAdmin=false', r.data.isAdmin === false);
  const hasPrivate = (r.data.links || []).some(l => l.visibility === 'private');
  ok('未登录时私密书签被过滤', hasPrivate === false);
  ok('返回默认设置对象', r.data.settings && typeof r.data.settings === 'object');
  ok('卡片透明度设置存在', r.data.settings.card && r.data.settings.card.opacity !== undefined);
}

/* ---------- 3. 登录鉴权 ---------- */
console.log('\n[3] 登录鉴权');
{
  const r1 = await call('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'wrong-pass' } });
  ok('错误密码返回 401', r1.status === 401, 'status=' + r1.status);

  const r2 = await call('/api/auth/check');
  ok('未登录 check 返回 isAdmin=false', r2.data && r2.data.isAdmin === false);

  const r3 = await call('/api/admin/data');
  ok('未登录访问管理数据返回 401', r3.status === 401, 'status=' + r3.status);

  const r4 = await call('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  ok('默认账号登录成功', r4.status === 200 && r4.data.ok === true, JSON.stringify(r4.data));
  ok('登录后拿到会话 Cookie', cookie.indexOf('navbox_token=') === 0, cookie);

  const r5 = await call('/api/auth/check');
  ok('登录后 check 返回 isAdmin=true', r5.data && r5.data.isAdmin === true);

  const r6 = await call('/api/admin/data');
  ok('登录后可读管理数据', r6.status === 200 && r6.data.ok === true, 'status=' + r6.status);
  const priv = (r6.data.links || []).filter(l => l.visibility === 'private');
  ok('管理员可见私密书签', priv.length > 0, '私密数=' + priv.length);
  ok('管理数据含 webdav/backupLog 字段', 'webdav' in r6.data && 'backupLog' in r6.data);
}

/* ---------- 4. 书签增删改 ---------- */
console.log('\n[4] 书签增删改');
let newLinkId = '';
{
  const c = await call('/api/admin/link', {
    method: 'POST',
    body: { action: 'create', link: { title: '测试站点', url: 'example.com/test', desc: '冒烟测试用', visibility: 'private' } }
  });
  ok('创建书签成功', c.status === 200 && c.data.ok === true, JSON.stringify(c.data));
  newLinkId = c.data.link && c.data.link.id;
  ok('返回书签 id', !!newLinkId);
  ok('无协议网址自动补 https://', c.data.link && c.data.link.url === 'https://example.com/test',
    c.data.link && c.data.link.url);
  ok('私密属性已保存', c.data.link && c.data.link.visibility === 'private');
  ok('标题长度受控', c.data.link && c.data.link.title.length <= 80);

  const u = await call('/api/admin/link', {
    method: 'POST',
    body: { action: 'update', id: newLinkId, link: { title: '测试站点(改)', desc: '已更新', iconType: 'text' } }
  });
  ok('更新书签成功', u.status === 200 && u.data.ok === true, JSON.stringify(u.data));
  ok('标题已更新', u.data.link.title === '测试站点(改)', u.data.link.title);
  ok('图标类型已更新为 text', u.data.link.iconType === 'text');
  ok('更新时保留了原 url', u.data.link.url === 'https://example.com/test', u.data.link.url);

  const bad = await call('/api/admin/link', { method: 'POST', body: { action: 'create', link: { title: '无地址' } } });
  ok('缺少 url 时返回 400', bad.status === 400, 'status=' + bad.status);

  const xss = await call('/api/admin/link', {
    method: 'POST',
    body: { action: 'create', link: { title: '<script>alert(1)</script>', url: 'https://xss.test' } }
  });
  ok('标题中的脚本标签被原样存储（前端负责转义）', xss.status === 200);
  const xssId = xss.data.link && xss.data.link.id;

  const del = await call('/api/admin/link', { method: 'POST', body: { action: 'delete', ids: [xssId] } });
  ok('删除书签成功', del.status === 200 && del.data.deleted === 1, JSON.stringify(del.data));
}

/* ---------- 5. 分组与排序 ---------- */
console.log('\n[5] 分组管理与排序');
let g1 = '', g2 = '';
{
  const a = await call('/api/admin/group', { method: 'POST', body: { action: 'create', group: { name: '测试组A', icon: '🅰️' } } });
  ok('创建分组 A', a.status === 200 && a.data.ok === true);
  g1 = a.data.group.id;
  const b = await call('/api/admin/group', { method: 'POST', body: { action: 'create', group: { name: '测试组B', icon: '🅱️' } } });
  ok('创建分组 B', b.status === 200);
  g2 = b.data.group.id;
  ok('分组自动分配递增 order', b.data.group.order > a.data.group.order,
    'A=' + a.data.group.order + ' B=' + b.data.group.order);

  const up = await call('/api/admin/group', {
    method: 'POST', body: { action: 'reorder', orders: [{ id: g2, order: 1 }, { id: g1, order: 2 }] }
  });
  ok('分组重排成功', up.status === 200 && up.data.ok === true);
  const arr = up.data.groups || [];
  ok('重排后 B 排在 A 前面', arr.findIndex(x => x.id === g2) < arr.findIndex(x => x.id === g1));

  const ren = await call('/api/admin/group', { method: 'POST', body: { action: 'update', id: g1, group: { name: '测试组A改', icon: '⭐' } } });
  ok('分组重命名成功', ren.data.group.name === '测试组A改' && ren.data.group.icon === '⭐');

  // 把测试书签移入分组 A
  await call('/api/admin/link', { method: 'POST', body: { action: 'update', id: newLinkId, link: { groupId: g1 } } });

  const blockDel = await call('/api/admin/group', { method: 'POST', body: { action: 'delete', id: g1 } });
  ok('分组内有书签时拒绝删除(409)', blockDel.status === 409, 'status=' + blockDel.status);
  ok('409 响应告知受影响数量', blockDel.data && blockDel.data.affected === 1, JSON.stringify(blockDel.data));

  const forceDel = await call('/api/admin/group', { method: 'POST', body: { action: 'delete', id: g1, force: true } });
  ok('force=true 时连同书签删除', forceDel.status === 200 && forceDel.data.deletedLinks === 1, JSON.stringify(forceDel.data));
  await call('/api/admin/group', { method: 'POST', body: { action: 'delete', id: g2 } });

  const chk = await call('/api/admin/data');
  ok('删除后书签已同步移除', !(chk.data.links || []).some(l => l.id === newLinkId));
}

/* ---------- 6. 站点设置 ---------- */
console.log('\n[6] 站点设置（背景 / 卡片透明度 / 布局）');
{
  const r = await call('/api/admin/settings', {
    method: 'POST',
    body: {
      settings: {
        siteTitle: '我的导航站',
        siteSubtitle: '副标题测试',
        background: { type: 'url', url: 'https://i.example.com/bg.jpg', blur: 6, brightness: 90, overlay: 45 },
        card: { opacity: 55, bgColor: '#101828', blur: 18, radius: 20, textColor: '#ffffff', hoverScale: false },
        layout: { minCardWidth: 200, showDesc: false, denseMobile: true },
        favicon: { provider: 'icon.horse' },
        search: { enabled: true, placeholder: '找点什么…', openInNewTab: false }
      }
    }
  });
  ok('保存设置成功', r.status === 200 && r.data.ok === true, JSON.stringify(r.data).slice(0, 200));
  const s = r.data.settings;
  ok('标题已保存', s.siteTitle === '我的导航站');
  ok('卡片透明度已保存', s.card.opacity === 55, String(s.card.opacity));
  ok('卡片背景色已保存', s.card.bgColor === '#101828');
  ok('背景类型/图床地址已保存', s.background.type === 'url' && s.background.url === 'https://i.example.com/bg.jpg');
  ok('背景模糊/亮度/遮罩已保存', s.background.blur === 6 && s.background.brightness === 90 && s.background.overlay === 45);
  ok('布局设置已保存', s.layout.minCardWidth === 200 && s.layout.denseMobile === true);
  ok('图标源已保存', s.favicon.provider === 'icon.horse');
  ok('搜索设置已保存', s.search.placeholder === '找点什么…');

  // 越界值应被夹紧
  const r2 = await call('/api/admin/settings', {
    method: 'POST',
    body: { settings: { card: { opacity: 999, blur: -5, radius: 888 }, background: { overlay: 200 } } }
  });
  ok('透明度越界值被夹紧到 100', r2.data.settings.card.opacity === 100, String(r2.data.settings.card.opacity));
  ok('模糊负值被夹紧到 0', r2.data.settings.card.blur === 0, String(r2.data.settings.card.blur));
  ok('圆角越界被夹紧到 40', r2.data.settings.card.radius === 40, String(r2.data.settings.card.radius));
  ok('遮罩越界被夹紧到 95', r2.data.settings.background.overlay === 95, String(r2.data.settings.background.overlay));

  // 非法枚举值应回退
  const r3 = await call('/api/admin/settings', {
    method: 'POST', body: { settings: { theme: 'neon', favicon: { provider: 'evil.com' } } }
  });
  ok('非法主题值回退为 auto', r3.data.settings.theme === 'auto', r3.data.settings.theme);
  ok('非法图标源被拒绝', r3.data.settings.favicon.provider === 'icon.horse', r3.data.settings.favicon.provider);

  // 恢复
  await call('/api/admin/settings', {
    method: 'POST',
    body: { settings: { siteTitle: 'NavBox 导航', siteSubtitle: '简洁、快速、可自定义的个人网址导航', theme: 'auto', card: { opacity: 82, bgColor: '#ffffff', blur: 12, radius: 14, textColor: '#1f2430', hoverScale: true }, background: { type: 'gradient', url: '', blur: 0, brightness: 100, overlay: 30 }, layout: { minCardWidth: 168, showDesc: true, denseMobile: false }, favicon: { provider: 'favicon.im' }, search: { enabled: true, placeholder: '搜索书签…', openInNewTab: true } } }
  });
}

/* ---------- 7. 背景图上传 ---------- */
console.log('\n[7] 背景图上传与大小限制');
{
  // 构造一个约 20KB 的 base64 假图片（仅验证存储与校验链路）
  const pngHeader = 'data:image/png;base64,';
  const small = pngHeader + 'A'.repeat(20000);
  const r = await call('/api/admin/background', { method: 'POST', body: { dataUrl: small } });
  ok('上传小体积 base64 图片成功', r.status === 200 && r.data.ok === true, JSON.stringify(r.data));

  const bad = await call('/api/admin/background', { method: 'POST', body: { dataUrl: 'data:text/html;base64,AAAA' } });
  ok('拒绝非图片 MIME 类型', bad.status === 400, 'status=' + bad.status);

  const d = await call('/api/admin/data');
  ok('背景图已可在管理数据中读回', !!(d.data.background && d.data.background.dataUrl));

  const bs = await call('/api/bootstrap');
  ok('前台 bootstrap 返回背景数据', !!(bs.data.background && bs.data.background.dataUrl));

  const del = await call('/api/admin/background', { method: 'POST', body: { action: 'delete' } });
  ok('删除背景图成功', del.status === 200 && del.data.deleted === true);
  const d2 = await call('/api/admin/data');
  ok('删除后背景数据为空', d2.data.background === null);
}

/* ---------- 8. 导出 ---------- */
console.log('\n[8] 导出 JSON / HTML');
{
  const rj = await call('/api/export?format=json&scope=all');
  ok('导出 JSON（含私密）成功', rj.status === 200 && rj.data.app === 'NavBox', 'status=' + rj.status);
  ok('导出 JSON 含 groups/links/settings', Array.isArray(rj.data.groups) && Array.isArray(rj.data.links) && !!rj.data.settings);
  ok('导出 JSON 含私密书签', (rj.data.links || []).some(l => l.visibility === 'private'));

  const rp = await call('/api/export?format=json&scope=public');
  ok('导出 JSON（仅公开）不含私密', !(rp.data.links || []).some(l => l.visibility === 'private'));
  ok('公开导出数量少于全量导出', (rp.data.links || []).length < (rj.data.links || []).length);

  const rh = await call('/api/export?format=html&scope=all');
  const html = typeof rh.data === 'string' ? rh.data : '';
  ok('导出 HTML 成功', rh.status === 200);
  ok('HTML 为 Netscape 书签格式', html.indexOf('<!DOCTYPE NETSCAPE-Bookmark-file-1>') > -1);
  ok('HTML 含分组标题 H3', /<DT><H3>/.test(html));
  ok('HTML 含 HREF 链接', /HREF="/.test(html));
  ok('HTML 标记了私密书签', /PRIVATE="1"/.test(html));
}

/* ---------- 9. 导入 ---------- */
console.log('\n[9] 导入（JSON 合并 / 覆盖 / HTML）');
{
  const exported = await call('/api/export?format=json&scope=all');
  const before = (exported.data.links || []).length;

  // 合并模式：同内容应全部去重
  const m1 = await call('/api/admin/import', { method: 'POST', body: { mode: 'merge', data: JSON.stringify(exported.data) } });
  ok('JSON 合并导入成功', m1.status === 200 && m1.data.ok === true, JSON.stringify(m1.data));
  ok('重复内容按 URL 去重（added=0）', m1.data.added === 0, 'added=' + m1.data.added);
  ok('去重跳过数量等于原数量', m1.data.skipped === before, 'skipped=' + m1.data.skipped);

  // 合并新数据
  const newData = {
    groups: [{ id: 'gi1', name: '导入测试组', icon: '📥', order: 99 }],
    links: [{ id: 'li1', groupId: 'gi1', title: '导入书签一', url: 'https://import-one.test', visibility: 'public' },
            { id: 'li2', groupId: 'gi1', title: '导入书签二', url: 'https://import-two.test', visibility: 'private' }]
  };
  const m2 = await call('/api/admin/import', { method: 'POST', body: { mode: 'merge', data: JSON.stringify(newData) } });
  ok('合并新书签成功', m2.status === 200 && m2.data.added === 2, JSON.stringify(m2.data));
  const afterMerge = await call('/api/admin/data');
  ok('合并后总数增加 2', (afterMerge.data.links || []).length === before + 2);
  ok('合并时保留原有分组', (afterMerge.data.groups || []).some(g => g.name === '常用'));
  ok('导入分组已建立映射', (afterMerge.data.links || []).some(l => l.url === 'https://import-one.test'));
  const importedPriv = (afterMerge.data.links || []).find(l => l.url === 'https://import-two.test');
  ok('导入的私密属性被保留', importedPriv && importedPriv.visibility === 'private');

  // HTML 导入
  const htmlData = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>' +
    '<DT><H3>浏览器导入组</H3><DL><p>' +
    '<DT><A HREF="https://from-html.test" ICON="https://from-html.test/fav.png">来自HTML</A>' +
    '<DT><A HREF="https://priv-html.test" PRIVATE="1">HTML私密</A>' +
    '</DL><p></DL><p>';
  const h = await call('/api/admin/import', { method: 'POST', body: { mode: 'merge', data: htmlData } });
  ok('HTML 书签导入成功', h.status === 200 && h.data.ok === true, JSON.stringify(h.data));
  ok('HTML 导入新增 2 条', h.data.added === 2, 'added=' + h.data.added);
  const afterHtml = await call('/api/admin/data');
  const htmlLink = (afterHtml.data.links || []).find(l => l.url === 'https://from-html.test');
  ok('HTML 导入的 ICON 被识别为自定义图标', htmlLink && htmlLink.iconType === 'custom' && htmlLink.icon === 'https://from-html.test/fav.png',
    htmlLink ? htmlLink.iconType + ' / ' + htmlLink.icon : 'not found');
  const htmlPriv = (afterHtml.data.links || []).find(l => l.url === 'https://priv-html.test');
  ok('HTML 的 PRIVATE 标记被解析为私密', htmlPriv && htmlPriv.visibility === 'private');
  ok('HTML 分组名被正确提取', (afterHtml.data.groups || []).some(g => g.name === '浏览器导入组'));

  // 非法内容
  const badImp = await call('/api/admin/import', { method: 'POST', body: { mode: 'merge', data: 'random plain text here' } });
  ok('无法识别的内容返回错误', badImp.status === 400 || (badImp.data && badImp.data.ok === false), JSON.stringify(badImp.data).slice(0, 120));
  const badJson = await call('/api/admin/import', { method: 'POST', body: { mode: 'merge', data: '{broken json' } });
  ok('损坏的 JSON 返回 400', badJson.status === 400, 'status=' + badJson.status);

  // 覆盖模式恢复
  const rep = await call('/api/admin/import', { method: 'POST', body: { mode: 'replace', data: JSON.stringify(exported.data) } });
  ok('覆盖模式导入成功', rep.status === 200 && rep.data.mode === 'replace', JSON.stringify(rep.data));
  const afterRep = await call('/api/admin/data');
  ok('覆盖后数量回到导入前', (afterRep.data.links || []).length === before, 'now=' + (afterRep.data.links || []).length + ' before=' + before);
  ok('覆盖后清掉了导入的临时分组', !(afterRep.data.groups || []).some(g => g.name === '导入测试组'));
}

/* ---------- 10. WebDAV 配置 ---------- */
console.log('\n[10] WebDAV 配置与备份容错');
{
  const badUrl = await call('/api/admin/webdav', { method: 'POST', body: { action: 'save', url: 'ftp://x', path: '/b' } });
  ok('非 http(s) 地址被拒绝', badUrl.status === 400, 'status=' + badUrl.status);

  const save = await call('/api/admin/webdav', {
    method: 'POST',
    body: { url: 'https://dav.invalid-host-for-test.local/dav/', path: '/navbox-backup', username: 'tester', password: 'secret123', autoBackup: true, intervalHours: 6, keep: 5 }
  });
  ok('保存 WebDAV 配置成功', save.status === 200 && save.data.ok === true, JSON.stringify(save.data).slice(0, 160));
  ok('返回 cron 令牌', typeof save.data.cronToken === 'string' && save.data.cronToken.length >= 24);
  ok('响应中不回显密码', JSON.stringify(save.data).indexOf('secret123') === -1);

  const g = await call('/api/admin/webdav', { method: 'GET' });
  ok('读取配置成功', g.status === 200 && g.data.ok === true);
  ok('配置回显 username 但不回显密码', g.data.config.username === 'tester' && JSON.stringify(g.data.config).indexOf('secret123') === -1);
  ok('以 passwordSet 布尔值表示已存密码', g.data.config.passwordSet === true);
  ok('自动备份参数已保存', g.data.config.autoBackup === true && g.data.config.intervalHours === 6 && g.data.config.keep === 5);

  // 留空密码应保留原密码
  const save2 = await call('/api/admin/webdav', { method: 'POST', body: { url: 'https://dav.invalid-host-for-test.local/dav/', path: '/navbox-backup', username: 'tester', password: '', autoBackup: false, intervalHours: 24, keep: 10 } });
  ok('密码留空时保持原值(passwordSet 仍为 true)', save2.data.config.passwordSet === true);

  // 不可达主机的备份应优雅失败并记录日志
  const bk = await call('/api/admin/webdav', { method: 'POST', body: { action: 'backup' } });
  ok('不可达服务器时备份返回失败而非 500', bk.status === 200 && bk.data.ok === false, 'status=' + bk.status + ' ' + JSON.stringify(bk.data).slice(0, 140));
  ok('失败原因被写入日志', bk.data.result && typeof bk.data.result.error === 'string');

  const lg = await call('/api/admin/webdav', { method: 'GET' });
  ok('备份日志已记录失败条目', Array.isArray(lg.data.log) && lg.data.log.length > 0 && lg.data.log[0].ok === false);

  // 定时任务令牌校验
  const noTok = await call('/api/cron/backup', { method: 'POST', body: {} });
  ok('无令牌调用 cron 返回 403', noTok.status === 403, 'status=' + noTok.status);
  const badTok = await call('/api/cron/backup', { method: 'POST', body: { token: 'wrong-token' } });
  ok('错误令牌调用 cron 返回 403', badTok.status === 403, 'status=' + badTok.status);
  const goodTok = await call('/api/cron/backup', { method: 'POST', body: { token: save.data.cronToken } });
  ok('正确令牌可触发 cron（主机不可达故备份失败）', goodTok.status === 200 && goodTok.data.ok === false, 'status=' + goodTok.status);
  ok('cron 触发的日志标记为 cron', goodTok.data.result && goodTok.data.result.trigger === 'cron');

  // 测试连接
  const t = await call('/api/admin/webdav', { method: 'POST', body: { action: 'test' } });
  ok('测试连接返回结构化结果而非崩溃', t.status === 200 && typeof t.data === 'object');

  // 清理
  const del = await call('/api/admin/webdav', { method: 'POST', body: { action: 'delete' } });
  ok('删除 WebDAV 配置成功', del.status === 200 && del.data.deleted === true);
}

/* ---------- 11. 越权与请求体限制 ---------- */
console.log('\n[11] 安全边界');
{
  // 先清空会话，确保是在未登录状态下验证越权拦截
  cookie = '';
  const noTok = await call('/api/admin/webdav', { method: 'POST', body: { action: 'save', url: 'https://x.test' } });
  ok('管理接口未登录时拒绝(401)', noTok.status === 401, 'status=' + noTok.status);

  const forged = await call('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  ok('重新登录获取有效会话', forged.status === 200);

  // 篡改令牌
  const realCookie = cookie;
  cookie = 'navbox_token=' + realCookie.split('=')[1].slice(0, -3) + 'abc';
  const tampered = await call('/api/admin/data');
  ok('篡改后的令牌被拒绝(401)', tampered.status === 401, 'status=' + tampered.status);
  cookie = realCookie;
  const restored = await call('/api/admin/data');
  ok('恢复正确令牌后可正常访问', restored.status === 200);

  // GET 方法访问仅 POST 接口
  const wrongMethod = await call('/api/auth/login');
  ok('GET 访问登录接口返回 405', wrongMethod.status === 405, 'status=' + wrongMethod.status);

  // 不存在的路由
  const nf = await call('/api/nonexistent-route');
  ok('未知接口返回 404', nf.status === 404, 'status=' + nf.status);

  const nonApi = await call('/not-api-path');
  ok('非 /api/ 路径不被函数接管', nonApi.status === 404 || nonApi.status === 200, 'status=' + nonApi.status);

  // 非法 JSON
  const raw = await fetch(BASE + '/api/admin/link', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie }, body: '{not json'
  });
  ok('非法 JSON 请求体返回 400', raw.status === 400, 'status=' + raw.status);
}

/* ---------- 12. 修改账号 ---------- */
console.log('\n[12] 修改管理员名称与密码');
{
  const wrongCur = await call('/api/auth/account', { method: 'POST', body: { currentPassword: 'bad', newUsername: 'boss' } });
  ok('当前密码错误时返回 403', wrongCur.status === 403, 'status=' + wrongCur.status);

  const shortPw = await call('/api/auth/account', { method: 'POST', body: { currentPassword: 'admin123', newPassword: '123' } });
  ok('过短新密码被拒绝', shortPw.status === 400, 'status=' + shortPw.status);

  const badUser = await call('/api/auth/account', { method: 'POST', body: { currentPassword: 'admin123', newUsername: 'a' } });
  ok('过短用户名被拒绝', badUser.status === 400, 'status=' + badUser.status);

  const rename = await call('/api/auth/account', { method: 'POST', body: { currentPassword: 'admin123', newUsername: 'navboss' } });
  ok('仅改用户名成功', rename.status === 200 && rename.data.username === 'navboss', JSON.stringify(rename.data));
  ok('仅改用户名时不标记密码已改', rename.data.passwordChanged === false);

  const stillWork = await call('/api/admin/data');
  ok('改名后原会话仍有效', stillWork.status === 200);

  const changePw = await call('/api/auth/account', { method: 'POST', body: { currentPassword: 'admin123', newPassword: 'Str0ng!Pass#2026' } });
  ok('修改密码成功', changePw.status === 200 && changePw.data.passwordChanged === true, JSON.stringify(changePw.data));
  ok('改密后重新签发了会话 Cookie', cookie.indexOf('navbox_token=') === 0);
  const cur = await call('/api/admin/data');
  ok('新会话可正常访问', cur.status === 200);

  const oldPw = await call('/api/auth/login', { method: 'POST', body: { username: 'navboss', password: 'admin123' } });
  ok('旧密码登录失败', oldPw.status === 401, 'status=' + oldPw.status);
  const oldName = await call('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'Str0ng!Pass#2026' } });
  ok('旧用户名登录失败', oldName.status === 401, 'status=' + oldName.status);
  const newLogin = await call('/api/auth/login', { method: 'POST', body: { username: 'navboss', password: 'Str0ng!Pass#2026' } });
  ok('新用户名+新密码登录成功', newLogin.status === 200 && newLogin.data.ok === true, JSON.stringify(newLogin.data));

  const accInfo = await call('/api/admin/data');
  ok('账号信息标记为非默认密码', accInfo.data.account && accInfo.data.account.isDefault === false);
  ok('账号信息不泄露哈希与盐', !JSON.stringify(accInfo.data.account).match(/hash|salt/));
  ok('账号信息不泄露签名密钥', !JSON.stringify(accInfo.data).match(/signSecret/));

  // 回归：登录后连续多次请求会话必须稳定（模拟线上"登录后几秒被踢回登录页"的场景）
  let stableFails = 0;
  for (let i = 0; i < 6; i++) {
    const chk = await call('/api/auth/check');
    if (!(chk.status === 200 && chk.data && chk.data.isAdmin === true)) stableFails++;
    const dat = await call('/api/admin/data');
    if (dat.status !== 200) stableFails++;
  }
  ok('登录后连续 6 轮 check+data 会话保持稳定', stableFails === 0, '失败次数=' + stableFails);

  // 回归：bootstrap 在登录态下也应稳定返回 isAdmin=true（前台入口状态依赖它）
  const bsAuth = await call('/api/bootstrap');
  ok('登录态下 bootstrap 返回 isAdmin=true', bsAuth.status === 200 && bsAuth.data.isAdmin === true);

  // 还原用户名与密码为默认值，方便用户开箱体验（否则本地跑完测试后默认密码会失效）
  await call('/api/auth/account', { method: 'POST', body: { currentPassword: 'Str0ng!Pass#2026', newUsername: 'admin', newPassword: 'admin123' } });
  const d2 = await call('/api/admin/data');
  ok('用户名已还原为 admin', d2.data.account.username === 'admin');

  // 验证还原后确实能用默认账号登录
  cookie = '';
  const relogin = await call('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  ok('还原后可用默认账号 admin/admin123 重新登录', relogin.status === 200 && relogin.data.ok === true,
    'status=' + relogin.status);
  // 改密会重签密钥路径，新会话同样必须稳定
  const postRestore = await call('/api/admin/data');
  ok('还原密码后新会话仍可访问管理数据', postRestore.status === 200 && postRestore.data.ok === true,
    'status=' + postRestore.status);
}

/* ---------- 13. 登出 ---------- */
console.log('\n[13] 登出');
{
  const r = await call('/api/auth/logout', { method: 'POST', body: {} });
  ok('登出成功', r.status === 200 && r.data.ok === true);
  const after = await call('/api/admin/data');
  ok('登出后管理接口返回 401', after.status === 401, 'status=' + after.status);
  const bs = await call('/api/bootstrap');
  ok('登出后前台仍可访问公开数据', bs.status === 200 && bs.data.isAdmin === false);
  ok('登出后私密书签不再返回', !(bs.data.links || []).some(l => l.visibility === 'private'));
}

/* ---------- 14. 静态资源 ---------- */
console.log('\n[14] 静态资源');
{
  const idx = await fetch(BASE + '/');
  const idxText = await idx.text();
  ok('首页返回 200', idx.status === 200);
  ok('首页为 HTML 文档', idxText.indexOf('<!DOCTYPE html>') > -1);
  ok('首页引用了 nav.css', idxText.indexOf('/assets/nav.css') > -1);
  ok('首页引用了 admin.js', idxText.indexOf('/assets/admin.js') > -1);
  ok('首页包含管理后台容器', idxText.indexOf('id="adminMask"') > -1);
  ok('viewport 已设置（移动端自适应）', /name="viewport"[^>]*width=device-width/.test(idxText));

  for (const p of ['/assets/nav.css', '/assets/nav.js', '/assets/admin.css', '/assets/admin.js']) {
    const r = await fetch(BASE + p);
    const t = await r.text();
    ok('资源 ' + p + ' 可访问且非空', r.status === 200 && t.length > 500, 'status=' + r.status + ' len=' + t.length);
  }
}

/* ---------- 15. 登录态稳定回归（前端源码静态断言） ---------- */
console.log('\n[15] 登录态稳定回归（修复“登录后数秒被踢回登录页”）');
{
  const adminRaw = await (await fetch(BASE + '/assets/admin.js')).text();
  // 静态断言基于「剥离注释后的代码」做位置比较，
  // 否则注释里出现的同名标识符（如 refreshAdminEntry）会抢先命中造成误报
  const adminSrc = adminRaw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1');

  // 根因 1：登录成功后必须先同步 nav.js 状态，再刷新入口按钮，
  // 否则 refreshAdminEntry 会用旧状态经 syncAuth(false) 把登录态打回
  const loginStart = adminSrc.indexOf('S.isAdmin = true;');
  ok('测试前置：定位到登录成功处理段', loginStart > -1);
  // 注意：renderShell(); 在 open() 中更早出现，必须从 loginStart 之后搜索
  const loginEnd = adminSrc.indexOf('renderShell();', loginStart);
  const loginBlock = adminSrc.slice(loginStart, loginEnd > -1 ? loginEnd : loginStart + 1200);
  ok('登录成功处理中先同步 NavBox.state 再 refreshAdminEntry',
    loginBlock.indexOf('NavBox.state.isAdmin = true') > -1 &&
    loginBlock.indexOf('NavBox.state.isAdmin = true') < loginBlock.indexOf('refreshAdminEntry()'),
    '检查 admin.js 登录成功处理段');

  // 根因 1 连带：401 处理必须清理 nav.js 状态，避免 refreshAdminEntry 回填旧 true 造成循环
  const e401Start = adminSrc.indexOf('if (e.status === 401)');
  ok('测试前置：定位到 401 处理段', e401Start > -1);
  const e401End = adminSrc.indexOf('renderLogin();', e401Start);
  const e401Block = adminSrc.slice(e401Start, e401End > -1 ? e401End : e401Start + 900);
  ok('401 处理中同步清理 NavBox.state',
    e401Block.indexOf('NavBox.state.isAdmin = false') > -1);

  // 并发保护：loadAdminData 有 in-flight 守卫
  ok('loadAdminData 具备并发请求守卫',
    adminSrc.indexOf('adminDataInFlight') > -1);

  // 根因 2：签名密钥必须内联在 admin 记录（与 tokenVersion 同条读写），
  // 消除多边缘节点下独立密钥键被重新生成、导致全员令牌失效的竞态
  const fs = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  // 项目路径含中文时 URL.pathname 会百分号编码，必须用 fileURLToPath 还原
  const fnPath = fileURLToPath(new URL('../edge-functions/api/[[default]].js', import.meta.url));
  const fnSrc = fs.readFileSync(fnPath, 'utf8');
  ok('后端 getSecret 已改为 (admin, kv) 双参签名',
    /async function getSecret\(admin, kv\)/.test(fnSrc));
  ok('后端不再以旧单参形式调用 getSecret(kv)',
    fnSrc.indexOf('getSecret(kv)') === -1);
  ok('密钥内联于 signSecret 字段并随 admin 记录写入',
    fnSrc.indexOf('admin.signSecret = secret') > -1 &&
    fnSrc.indexOf('writeJSON(kv, K.admin, admin)') > -1);
  ok('保留旧独立密钥键的一次性迁移逻辑',
    fnSrc.indexOf('kv.get(K.secret)') > -1);
}

/* ---------- 16. 私密设置 / 书签大小 / 背景图片回归 ---------- */
console.log('\n[16] 私密设置：批量可见性 / 书签大小 / 背景图片');
{
  // 本段需要管理员会话（第 13 段已登出）
  const lg = await call('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  ok('为新增功能重新登录成功', lg.status === 200 && lg.data.ok === true, JSON.stringify(lg.data));

  // ---- 准备：分组与书签 ----
  const g = await call('/api/admin/group', { method: 'POST', body: { action: 'create', group: { name: '设置测试组', icon: '🧪' } } });
  ok('创建设置测试分组', g.status === 200 && g.data.ok === true);
  const gid = g.data.group.id;
  const ids = [];
  for (let i = 1; i <= 3; i++) {
    const c = await call('/api/admin/link', {
      method: 'POST',
      body: { action: 'create', link: { title: '设置测试书签' + i, url: 'https://settings-test-' + i + '.invalid/', groupId: gid, visibility: 'public' } }
    });
    if (c.data && c.data.link) ids.push(c.data.link.id);
  }
  ok('创建 3 个测试书签', ids.length === 3, 'count=' + ids.length);

  // ---- 私密 / 公开批量设置 ----
  const b1 = await call('/api/admin/link', { method: 'POST', body: { action: 'bulk', ids: ids.slice(0, 2), visibility: 'private' } });
  ok('按 id 批量设为私密成功', b1.status === 200 && b1.data.updated === 2, JSON.stringify(b1.data));
  let data = await call('/api/admin/data');
  const privCount = ids.filter(id => (data.data.links || []).some(l => l.id === id && l.visibility === 'private')).length;
  ok('2 个书签已变为私密', privCount === 2, 'priv=' + privCount);

  const pm = await call('/api/admin/link', { method: 'POST', body: { action: 'bulk', ids: [], visibility: 'public' } });
  ok('批量操作缺少 id 时返回 400', pm.status === 400, 'status=' + pm.status);
  const pf = await call('/api/admin/link', { method: 'POST', body: { action: 'bulk', ids: ids, visibility: 'neon' } });
  ok('批量操作缺少有效字段时返回 400', pf.status === 400, 'status=' + pf.status);

  const b2 = await call('/api/admin/link', { method: 'POST', body: { action: 'bulk', all: true, filterGroupId: gid, visibility: 'private' } });
  ok('按分组批量设为私密成功', b2.status === 200 && b2.data.updated === 3, JSON.stringify(b2.data));
  // 用未登录的匿名请求验证：私密书签不应出现在 /api/bootstrap
  const bs1Raw = await fetch(BASE + '/api/bootstrap');
  const bs1 = { data: await bs1Raw.json() };
  ok('批量设为私密后前台不再返回这些书签',
    bs1Raw.status === 200 && bs1.data.isAdmin === false &&
    ids.every(id => !(bs1.data.links || []).some(l => l.id === id)));

  const b3 = await call('/api/admin/link', { method: 'POST', body: { action: 'bulk', ids: ids, visibility: 'public' } });
  ok('批量恢复公开成功', b3.status === 200 && b3.data.updated === 3, JSON.stringify(b3.data));

  // ---- 书签大小调整 ----
  const sz = await call('/api/admin/settings', {
    method: 'POST',
    body: { settings: { layout: { minCardWidth: 150, iconSize: 30, titleSize: 12.5, descSize: 10.5, cardPadding: 8, gridGap: 10 } } }
  });
  const L = sz.data.settings.layout;
  ok('书签大小设置已保存',
    L.iconSize === 30 && L.titleSize === 12.5 && L.descSize === 10.5 && L.cardPadding === 8 && L.gridGap === 10 && L.minCardWidth === 150,
    JSON.stringify(L));
  ok('尺寸设置不影响其他布局字段', L.showDesc === true && L.denseMobile === false, JSON.stringify(L));

  const sClamp = await call('/api/admin/settings', {
    method: 'POST',
    body: { settings: { layout: { iconSize: 999, titleSize: 1, descSize: -5, cardPadding: 99, gridGap: 0, minCardWidth: 999 } } }
  });
  const C = sClamp.data.settings.layout;
  ok('图标尺寸越界夹紧到 64', C.iconSize === 64, String(C.iconSize));
  ok('标题字号越界夹紧到 10', C.titleSize === 10, String(C.titleSize));
  ok('描述字号越界夹紧到 9', C.descSize === 9, String(C.descSize));
  ok('卡片内边距越界夹紧到 24', C.cardPadding === 24, String(C.cardPadding));
  ok('卡片间距越界夹紧到 6', C.gridGap === 6, String(C.gridGap));
  ok('卡片最小宽度越界夹紧到 420', C.minCardWidth === 420, String(C.minCardWidth));

  const bs2 = await call('/api/bootstrap');
  ok('前台 bootstrap 返回书签尺寸字段', bs2.data.settings.layout && bs2.data.settings.layout.iconSize === 64);
  ok('旧数据缺少尺寸字段时由 mergeSettings 补齐', typeof bs2.data.settings.layout.titleSize === 'number');

  // ---- 书签布局预设（排列方式） ----
  const cs = await call('/api/admin/settings', {
    method: 'POST', body: { settings: { layout: { cardStyle: 'tile' } } }
  });
  ok('图标墙排列方式已保存', cs.data.settings.layout.cardStyle === 'tile', cs.data.settings.layout.cardStyle);
  const csBad = await call('/api/admin/settings', {
    method: 'POST', body: { settings: { layout: { cardStyle: 'neon' } } }
  });
  ok('非法排列方式不会覆盖原值', csBad.data.settings.layout.cardStyle === 'tile', csBad.data.settings.layout.cardStyle);
  const bs3 = await (await fetch(BASE + '/api/bootstrap')).json();
  ok('前台 bootstrap 返回书签排列方式', bs3.settings.layout.cardStyle === 'tile');

  // ---- 自定义布局：图标位置 / 名称描述顺序 / 对齐 / 文字颜色 ----
  const custom = await call('/api/admin/settings', {
    method: 'POST',
    body: {
      settings: {
        card: { titleColor: '#CC0000', descColor: '#005500' },
        layout: { iconPosition: 'right', textOrder: 'desc-first', textAlign: 'center' }
      }
    }
  });
  const CUS = custom.data.settings;
  ok('名称 / 描述自定义颜色已保存',
    CUS.card.titleColor === '#cc0000' && CUS.card.descColor === '#005500',
    JSON.stringify(CUS.card));
  ok('图标位置 / 文字顺序 / 对齐已保存',
    CUS.layout.iconPosition === 'right' && CUS.layout.textOrder === 'desc-first' && CUS.layout.textAlign === 'center',
    JSON.stringify(CUS.layout));

  const badCustom = await call('/api/admin/settings', {
    method: 'POST',
    body: {
      settings: {
        card: { titleColor: 'red', descColor: '#12' },
        layout: { iconPosition: 'neon', textOrder: 'x', textAlign: 'x' }
      }
    }
  });
  ok('非法颜色回退为空（跟随主题）',
    badCustom.data.settings.card.titleColor === '' && badCustom.data.settings.card.descColor === '');
  ok('非法布局枚举保留原值',
    badCustom.data.settings.layout.iconPosition === 'right' &&
    badCustom.data.settings.layout.textOrder === 'desc-first' &&
    badCustom.data.settings.layout.textAlign === 'center');

  const bs4 = await (await fetch(BASE + '/api/bootstrap')).json();
  ok('前台 bootstrap 返回自定义布局字段',
    bs4.settings.layout.iconPosition === 'right' &&
    bs4.settings.layout.textOrder === 'desc-first' &&
    bs4.settings.layout.textAlign === 'center');

  // 恢复标准布局与默认文字颜色
  await call('/api/admin/settings', {
    method: 'POST',
    body: {
      settings: {
        card: { titleColor: '', descColor: '' },
        layout: { cardStyle: 'row', iconPosition: 'left', textOrder: 'title-first', textAlign: 'left', showDesc: true, minCardWidth: 168, iconSize: 38, titleSize: 14, descSize: 11.5, cardPadding: 11, gridGap: 14 }
      }
    }
  });

  // ---- 背景：外链图片 ----
  const bgUrl = 'https://i.example.com/bg-regression.jpg';
  const bgSave = await call('/api/admin/settings', {
    method: 'POST',
    body: { settings: { background: { type: 'url', url: bgUrl, blur: 0, brightness: 100, overlay: 30, gradient: 'linear-gradient(135deg,#667eea 0%,#764ba2 100%)' } } }
  });
  ok('外链图片背景设置已保存',
    bgSave.status === 200 && bgSave.data.settings.background.type === 'url' && bgSave.data.settings.background.url === bgUrl,
    JSON.stringify(bgSave.data.settings.background));
  const bgPublic = await (await fetch(BASE + '/api/bootstrap')).json();
  ok('前台 bootstrap 返回外链图片背景配置',
    bgPublic.settings.background.type === 'url' && bgPublic.settings.background.url === bgUrl);

  // ---- 背景：上传图片（base64 存 KV） ----
  const tiny = 'data:image/png;base64,' + 'A'.repeat(4000);
  const up = await call('/api/admin/background', { method: 'POST', body: { dataUrl: tiny } });
  ok('上传背景图到 KV 成功', up.status === 200 && up.data.ok === true, JSON.stringify(up.data));
  const upSettings = await call('/api/admin/settings', {
    method: 'POST',
    body: { settings: { background: { type: 'upload', url: '', blur: 0, brightness: 100, overlay: 30, gradient: 'linear-gradient(135deg,#667eea 0%,#764ba2 100%)' } } }
  });
  ok('上传类型背景设置已持久化', upSettings.data.settings.background.type === 'upload',
    JSON.stringify(upSettings.data.settings.background));
  const upData = await call('/api/admin/data');
  ok('管理数据可读回 KV 中的背景图', !!(upData.data.background && upData.data.background.dataUrl));
  const upPublic = await (await fetch(BASE + '/api/bootstrap')).json();
  ok('前台 bootstrap 同时返回上传的背景图与类型',
    upPublic.settings.background.type === 'upload' && !!(upPublic.background && upPublic.background.dataUrl));

  // 清理背景并恢复渐变
  await call('/api/admin/background', { method: 'POST', body: { action: 'delete' } });
  await call('/api/admin/settings', {
    method: 'POST',
    body: { settings: { background: { type: 'gradient', url: '', blur: 0, brightness: 100, overlay: 30, gradient: 'linear-gradient(135deg,#667eea 0%,#764ba2 100%)' } } }
  });
  const bgClean = await call('/api/admin/data');
  ok('背景图与设置已恢复默认', bgClean.data.background === null && bgClean.data.settings.background.type === 'gradient');

  // ---- 清理 ----
  const del = await call('/api/admin/group', { method: 'POST', body: { action: 'delete', id: gid, force: true } });
  ok('清理设置测试分组及书签', del.status === 200 && del.data.deletedLinks === 3, JSON.stringify(del.data));
}

/* ---------- 17. 二级分组 ---------- */
console.log('\n[17] 二级分组：创建 / 层级限制 / HTML 导入导出 / 级联删除');
{
  const lg = await call('/api/auth/login', { method: 'POST', body: { username: 'admin', password: 'admin123' } });
  ok('为二级分组测试重新登录', lg.status === 200 && lg.data.ok === true);

  const p = await call('/api/admin/group', { method: 'POST', body: { action: 'create', group: { name: '二级测试父', icon: '🧪' } } });
  ok('创建父分组', p.status === 200 && p.data.group.parentId === '', JSON.stringify(p.data));
  const pid = p.data.group.id;

  const c = await call('/api/admin/group', {
    method: 'POST', body: { action: 'create', group: { name: '二级测试子', icon: '🧩', parentId: pid } }
  });
  ok('创建子分组并保存 parentId', c.status === 200 && c.data.group.parentId === pid, JSON.stringify(c.data));
  const cid = c.data.group.id;

  const third = await call('/api/admin/group', {
    method: 'POST', body: { action: 'create', group: { name: '三级分组', parentId: cid } }
  });
  ok('拒绝三级分组', third.status === 400, JSON.stringify(third.data));

  const renP = await call('/api/admin/group', { method: 'POST', body: { action: 'update', id: pid, group: { name: '二级测试父改' } } });
  ok('父分组重命名成功', renP.status === 200 && renP.data.group.name === '二级测试父改');

  const moveParent = await call('/api/admin/group', {
    method: 'POST', body: { action: 'update', id: pid, group: { name: '二级测试父改', parentId: 'grp_common' } }
  });
  ok('有子分组的分组不能改为子分组', moveParent.status === 409 && moveParent.data.children === 1,
    JSON.stringify(moveParent.data));

  const renC = await call('/api/admin/group', { method: 'POST', body: { action: 'update', id: cid, group: { name: '二级测试子改' } } });
  ok('更新子分组保留 parentId', renC.status === 200 && renC.data.group.parentId === pid);

  const lp = await call('/api/admin/link', {
    method: 'POST', body: { action: 'create', link: { title: '父书签', url: 'https://sub-parent.test', groupId: pid } }
  });
  const lc = await call('/api/admin/link', {
    method: 'POST', body: { action: 'create', link: { title: '子书签', url: 'https://sub-child.test', groupId: cid } }
  });
  ok('在父子分组下创建书签', lp.status === 200 && lc.status === 200);

  const d = await call('/api/admin/data');
  const pg = (d.data.groups || []).find(g => g.id === pid);
  const cg = (d.data.groups || []).find(g => g.id === cid);
  ok('管理数据返回父子关系', !!pg && !!cg && cg.parentId === pid);
  const bs = await (await fetch(BASE + '/api/bootstrap')).json();
  ok('前台 bootstrap 返回父子分组', (bs.groups || []).some(g => g.id === cid && g.parentId === pid));

  const html = await call('/api/export?format=html&scope=all');
  const text = typeof html.data === 'string' ? html.data : '';
  ok('HTML 导出包含父分组标题', text.indexOf('<H3>二级测试父改</H3>') > -1);
  ok('HTML 导出包含子分组标题', text.indexOf('<H3>二级测试子改</H3>') > -1);
  ok('HTML 导出中父子分组为嵌套结构',
    /<H3>二级测试父改<\/H3>[\s\S]*<H3>二级测试子改<\/H3>/.test(text));

  const nestedHtml = '<!DOCTYPE NETSCAPE-Bookmark-file-1><DL><p>' +
    '<DT><H3>导入父组</H3><DL><p>' +
    '<DT><A HREF="https://nested-parent.test">父组书签</A>' +
    '<DT><H3>导入子组</H3><DL><p>' +
    '<DT><A HREF="https://nested-child.test">子组书签</A>' +
    '</DL><p></DL><p></DL><p>';
  const imp = await call('/api/admin/import', { method: 'POST', body: { mode: 'merge', data: nestedHtml } });
  ok('嵌套 HTML 导入成功', imp.status === 200 && imp.data.added === 2, JSON.stringify(imp.data));

  const d2 = await call('/api/admin/data');
  const ip = (d2.data.groups || []).find(g => g.name === '导入父组');
  const ic = (d2.data.groups || []).find(g => g.name === '导入子组');
  ok('嵌套 HTML 解析出父子关系', !!ip && !!ic && ic.parentId === ip.id, JSON.stringify(ic));
  const cy = (d2.data.links || []).find(l => l.url === 'https://nested-child.test');
  ok('子组书签归属子分组', !!cy && !!ic && cy.groupId === ic.id);

  // JSON 合并同样保留父子关系
  const jsonNest = {
    groups: [
      { id: 'jp1', name: 'JSON父组', icon: '', order: 100 },
      { id: 'jc1', name: 'JSON子组', icon: '', parentId: 'jp1', order: 1 }
    ],
    links: [{ title: 'JSON子书签', url: 'https://json-nested.test', groupId: 'jc1', visibility: 'public' }]
  };
  const jimp = await call('/api/admin/import', { method: 'POST', body: { mode: 'merge', data: JSON.stringify(jsonNest) } });
  ok('JSON 合并导入父子分组', jimp.status === 200 && jimp.data.added === 1, JSON.stringify(jimp.data));
  const d4 = await call('/api/admin/data');
  const jp = (d4.data.groups || []).find(g => g.name === 'JSON父组');
  const jc = (d4.data.groups || []).find(g => g.name === 'JSON子组');
  ok('JSON 合并保留 parentId', !!jp && !!jc && jc.parentId === jp.id, JSON.stringify(jc));
  const jpDel = await call('/api/admin/group', { method: 'POST', body: { action: 'delete', id: jp.id, force: true } });
  ok('清理 JSON 合并的父子分组', jpDel.status === 200 && jpDel.data.deletedGroups === 2, JSON.stringify(jpDel.data));

  const del1 = await call('/api/admin/group', { method: 'POST', body: { action: 'delete', id: pid } });
  ok('删除含子分组的父分组需确认(409)', del1.status === 409 && del1.data.children === 1, JSON.stringify(del1.data));
  const del2 = await call('/api/admin/group', { method: 'POST', body: { action: 'delete', id: pid, force: true } });
  ok('force 删除父分组并级联子分组',
    del2.status === 200 && del2.data.deletedGroups === 2 && del2.data.deletedLinks === 2,
    JSON.stringify(del2.data));
  const d3 = await call('/api/admin/data');
  ok('父子分组及其书签已清理', !(d3.data.groups || []).some(g => g.id === pid || g.id === cid) &&
    !(d3.data.links || []).some(l => l.url === 'https://sub-child.test'));

  const ipDel = await call('/api/admin/group', { method: 'POST', body: { action: 'delete', id: ip.id, force: true } });
  ok('清理导入的父子分组', ipDel.status === 200 && ipDel.data.deletedGroups === 2, JSON.stringify(ipDel.data));
}

/* ---------- 汇总 ---------- */
console.log('\n' + '='.repeat(46));
console.log('  通过：' + pass + '    失败：' + fail + '    总计：' + (pass + fail));
console.log('='.repeat(46) + '\n');
process.exit(fail > 0 ? 1 : 0);
