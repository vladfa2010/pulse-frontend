/**
 * TZ-283 приёмка: скриншоты страницы тега (десктоп 1280 / мобайл 390) + DOM-пробы.
 * Временный скрипт — удалить после прогона. Токен берётся с сервера (ssh).
 */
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
  console.log('token len', token.length);
  const browser = await chromium.launch({ args: ['--no-sandbox'] });

  async function shot(route, output, width, height, fullPage) {
    const ctx = await browser.newContext({ viewport: { width, height } });
    const page = await ctx.newPage();
    await page.goto('https://pulse.inside-trade.ru/', { waitUntil: 'domcontentloaded' });
    await page.evaluate((t) => localStorage.setItem('pulse_token', t), token);
    await page.goto('https://pulse.inside-trade.ru' + route, { waitUntil: 'networkidle', timeout: 60000 });
    await page.waitForTimeout(4500);
    await page.screenshot({ path: output, fullPage: !!fullPage });
    const dom = await page.evaluate(() => ({
      chip: !!Array.from(document.querySelectorAll('button')).find((b) => b.textContent.includes('Только непрочитанные')),
      unseen: !!Array.from(document.querySelectorAll('span')).find((s) => s.textContent.trim() === 'Вы не видели'),
      history: !!Array.from(document.querySelectorAll('span')).find((s) => s.textContent.trim() === 'История'),
      carousel: !!document.querySelector('.tf-carousel'),
      dots: !!document.querySelector('.tf-dots'),
      wsum: !!document.querySelector('.wsum'),
      act: !!document.querySelector('.tf-act'),
      ucount: !!document.querySelector('.tpill-ucount'),
      histRows: document.querySelectorAll('.tf-hist-row').length,
    }));
    console.log(output, JSON.stringify(dom));
    await ctx.close();
  }

  await shot('/feed?tag=' + encodeURIComponent('Нефть'), 'screenshots/tz283-tag-desktop.png', 1280, 900, true);
  await shot('/feed?tag=' + encodeURIComponent('Нефть'), 'screenshots/tz283-tag-mobile.png', 390, 844, true);
  await browser.close();
  console.log('DONE');
})().catch((e) => { console.error(e); process.exit(1); });
