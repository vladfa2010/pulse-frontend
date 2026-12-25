const { execSync } = require('child_process');
const { chromium } = require('playwright-core');
const SSH = `sshpass -p 'M8f+y%ADY3sg' ssh -o ConnectTimeout=15 root@217.114.7.184`;
const out = execSync(
  `${SSH} 'docker exec pulse-backend node -e "const jwt=require(\\"/app/node_modules/jsonwebtoken\\");const uid=process.argv[1];console.log(jwt.sign({userId:uid},process.env.JWT_SECRET,{expiresIn:\\"2h\\"}))" $(docker exec pulse-postgres psql -U pulse_user -d pulse -t -A -c "SELECT id FROM users WHERE email='"'"'vladfa@ya.ru'"'"'")'`,
  { encoding: 'utf8', shell: '/bin/bash' }
).trim();
const token = out.split('\n').pop().trim();
(async () => {
  const browser = await chromium.launch({ args: ['--no-sandbox'] });
  for (const [w, h, label] of [[1280, 900, 'desktop'], [390, 844, 'mobile']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h } });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 120)));
    await page.goto('https://pulse.inside-trade.ru/', { waitUntil: 'domcontentloaded' });
    await page.evaluate((t) => localStorage.setItem('pulse_token', t), token);
    await page.goto('https://pulse.inside-trade.ru/feed?tag=' + encodeURIComponent('Нефть'), { waitUntil: 'networkidle', timeout: 60000 }).catch(e => errors.push('NAV:' + String(e).slice(0,80)));
    await page.waitForTimeout(5000);
    const info = await page.evaluate(() => ({
      url: location.search,
      pills: document.querySelectorAll('button[aria-pressed]').length,
      cards: document.querySelectorAll('[data-newsfeed-card]').length,
      ariaDots: document.querySelectorAll('[aria-label="Не прочитано"]').length,
      unseenHeader: !!Array.from(document.querySelectorAll('span')).find(s => s.textContent.trim() === 'Вы не видели'),
    }));
    console.log(label, JSON.stringify(info), 'errors:', JSON.stringify(errors));
    await ctx.close();
  }
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
