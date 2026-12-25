const { execSync } = require('child_process');
const { chromium } = require('playwright-core');
const SSH = `sshpass -p 'M8f+y%ADY3sg' ssh -o ConnectTimeout=15 root@217.114.7.184`;
function getToken() {
  const out = execSync(
    `${SSH} 'docker exec pulse-backend node -e "const jwt=require(\\"/app/node_modules/jsonwebtoken\\");const uid=process.argv[1];console.log(jwt.sign({userId:uid},process.env.JWT_SECRET,{expiresIn:\\"2h\\"}))" $(docker exec pulse-postgres psql -U pulse_user -d pulse -t -A -c "SELECT id FROM users WHERE email='"'"'vladfa@ya.ru'"'"'")'`,
    { encoding: 'utf8', shell: '/bin/bash' }
  ).trim();
  return out.split('\n').pop().trim();
}
(async () => {
  const token = getToken();
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  async function shot(route, output, width, height, fullPage) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto('https://pulse.inside-trade.ru/', { waitUntil: 'domcontentloaded' });
    await page.evaluate((t) => localStorage.setItem('pulse_token', t), token);
    await page.goto('https://pulse.inside-trade.ru' + route, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(5000);
    await page.screenshot({ path: output, fullPage: !!fullPage });
    const dom = await page.evaluate(() => ({
      chip: !!Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('Только непрочитанные')),
      unseen: !!Array.from(document.querySelectorAll('span')).find((s) => s.textContent.trim() === 'Вы не видели'),
      carousel: !!document.querySelector('.tf-carousel'),
      wsum: !!document.querySelector('.wsum'),
      wsumRange: document.querySelector('.wsum-range')?.textContent || null,
      actHead: !!Array.from(document.querySelectorAll('span')).find((s) => s.textContent.trim() === 'Активность по тегу'),
      actTicker: document.querySelector('.tf-act-ticker')?.textContent || null,
      dots: document.querySelectorAll('.unread-dot, [aria-label="Не прочитано"]').length,
      histNote: !!Array.from(document.querySelectorAll('span')).find((s) => s.textContent.includes('притушено')),
    }));
    console.log(output, JSON.stringify(dom));
    await ctx.close();
  }
  await shot('/feed?tag=' + encodeURIComponent('Нефть'), 'screenshots/tz283-fix-desktop.png', 1280, 900, true);
  await shot('/feed?tag=' + encodeURIComponent('Нефть'), 'screenshots/tz283-fix-mobile.png', 390, 844, true);
  await browser.close();
  console.log('DONE');
})().catch((e) => { console.error(e); process.exit(1); });
