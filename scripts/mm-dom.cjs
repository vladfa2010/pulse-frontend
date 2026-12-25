const { chromium } = require('playwright-core')
;(async () => {
  const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] })
  const page = await browser.newPage()
  await page.goto('https://pulse.inside-trade.ru/market-map', { waitUntil: 'networkidle', timeout: 30000 })
  await page.waitForTimeout(2500)
  const info = await page.evaluate(() => {
    const t = document.querySelector('.mm-lock-overlay .lk-t')
    const btn = document.querySelector('.mm-lock-overlay .lk-btn')
    const cs = t ? getComputedStyle(t) : null
    const sheets = Array.from(document.styleSheets).length
    // ищем правило .mm-lock-overlay в загруженных стилях
    let found = 0
    try {
      for (const sh of document.styleSheets) {
        for (const r of sh.cssRules) {
          if (r.selectorText && r.selectorText.includes('mm-lock-overlay')) found++
        }
      }
    } catch (e) { return { err: String(e) } }
    return {
      sheets,
      found,
      fontSize: cs?.fontSize,
      color: cs?.color,
      btnBg: btn ? getComputedStyle(btn).backgroundColor : null,
      cssVars: getComputedStyle(document.querySelector('.market-map')).getPropertyValue('--mm-cyan'),
    }
  })
  console.log(JSON.stringify(info, null, 1))
  await browser.close()
})()
