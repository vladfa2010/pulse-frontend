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
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  await page.goto('https://pulse.inside-trade.ru/', { waitUntil: 'domcontentloaded' });
  await page.evaluate((t) => localStorage.setItem('pulse_token', t), token);
  await page.goto('https://pulse.inside-trade.ru/feed?tag=' + encodeURIComponent('Нефть'), { waitUntil: 'networkidle', timeout: 60000 });
  await page.waitForTimeout(5000);
  const html = await page.evaluate(() => {
    const card = document.querySelector('[data-newsfeed-card]');
    if (!card) return 'NO CARD';
    const meta = card.querySelector('.text-\\[10px\\]');
    return { cardHtmlTail: card.innerHTML.slice(-600), dotCount: card.querySelectorAll('span[aria-label]').length };
  });
  console.log(JSON.stringify(html, null, 1).slice(0, 1500));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
