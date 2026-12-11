// Run with npm run test:ui and an installed Chrome, or set CHROME_BIN.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright-core');

const root = path.resolve(__dirname, '..');
const origin = 'http://127.0.0.1:8173';
const chart = path.join(path.dirname(require.resolve('chart.js')), 'chart.umd.js');

async function run() {
  const browser = await chromium.launch(process.env.CHROME_BIN
    ? {executablePath:process.env.CHROME_BIN}
    : {channel:'chrome'});
  try {
    const context = await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'});
    // Fulfill from disk. The app never contacts a real database or auth provider.
    await context.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) {
        if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.endsWith('/chart.umd.min.js')) {
          return route.fulfill({path:chart,contentType:'application/javascript'});
        }
        return route.abort();
      }
      const file = path.resolve(root,decodeURIComponent(url.pathname.slice(1) || 'index.html'));
      if (!file.startsWith(root+path.sep) || !fs.existsSync(file)) return route.abort();
      if (file === path.join(root,'index.html')) {
        let html = fs.readFileSync(file,'utf8').replace(/<script type="module">[\s\S]*?<\/script>/g,'');
        if (process.env.PERF_BASELINE === '1') html = html.replace(/<script src="assets\/performance\.js"><\/script>/g,'');
        return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
      }
      return route.fulfill({path:file});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(6500);
    await page.goto(origin);
    // The UI fixture intentionally removes the Firebase module. Mark the
    // connection as complete so the fixture can exercise the local shell.
    await page.evaluate(()=>window.kindrichFirebaseConnected?.());
    await page.click('#krPasswordToggle');
    assert.equal(await page.locator('#loginPassword').getAttribute('type'),'text');
    await page.click('#krResetPassword');
    assert.ok(await page.locator('#krRecoveryStatus').isVisible());
    await page.evaluate(()=>{
      window.firebaseWorkspaceReady = true;
      window.commitKindrichChanges=async workspace=>{window.qaPurchase=structuredClone(workspace.purchases.at(-1))};
      db.users = [{id:'review',username:'Layout reviewer',role:'admin'}];
      db.activeUser = 'review';
      db.roles = [{id:'admin',name:'Admin',nav:navDefs.map(([key])=>key),tabs:tabDefs.map(([key])=>key)}];
      db.projects = [
        {id:'qa-a',code:'QA-014',name:'Warehouse rehabilitation',company:'finebuild',status:'Ongoing',budget:1950000,retentionPercent:10,retentionDueDate:'2026-12-25'},
        {id:'qa-b',code:'QA-015',name:'Drainage improvements',company:'finebuild',status:'Completed',budget:1000000},
        {id:123,code:'LEG-123',name:'Legacy numeric project',company:'finebuild',status:'Active',budget:250000}
      ];
      db.complianceDocumentTemplates = [{id:'qa-template-1',name:'Completion Certificate'},{id:'qa-template-2',name:'Safety Clearance'}];
      db.complianceDocuments = [{id:'qa-compliance-1',project:'qa-a',templateId:'qa-template-1',documentName:'Completion Certificate',status:'Completed',complianceDate:'2026-12-10',remarks:'Approved'}];
      db.items = [{id:'qa-item',project:'qa-a',description:'Reinforcing bar',unit:'pcs',qty:400,unitCost:225}];
      db.purchases = [{id:'qa-purchase',project:'qa-a',itemId:'qa-item',description:'Reinforcing bar',qty:100,unitCost:223.45,date:todayLocal()}];
      loggedIn = true;
      render();
    });
    const navigationTimings = [];
    const go = async key => {
      const started = Date.now();
      await page.locator('#nav [data-nav="'+key+'"]').click();
      await page.waitForFunction(expected=>document.querySelector('#nav .active')?.dataset.nav===expected,key);
      navigationTimings.push(Date.now()-started);
    };
    const fits = async name => assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1),name+' has horizontal overflow');
    const hasProfit = () => page.waitForFunction(()=>{
      const card = [...document.querySelectorAll('.dashboard-summary .card')].find(x=>x.querySelector('label')?.textContent==='Estimated Actual Profit');
      return card?.querySelector('strong')?.textContent.includes(money(projects().reduce((value,p)=>value+window.actualProjectProfit(p),0)));
    });
    await hasProfit();
    assert.equal(await page.locator('.dashboard-summary [data-collection-difference-card]').count(),0,
      'Collected vs Expenses Difference should not appear on the Dashboard');
    await go('projects');
    await page.selectOption('#krProjectStatus','Completed');
    assert.equal(await page.locator('.project-card').count(),1);
    await page.selectOption('#krProjectStatus','');
    await page.selectOption('#krProjectSort','budget');
    assert.match(await page.locator('.project-card-title').first().innerText(),/Warehouse/);
    await page.fill('#search','Drainage');
    assert.equal(await page.locator('.project-card').count(),1);
    await page.fill('#search','');
    await page.click('#projectViewToggle');
    assert.ok(await page.locator('#projectCards table').isVisible());
    await page.click('#projectViewToggle');
    await page.locator('.project-card-title[data-project="qa-a"]').click();
    await page.waitForSelector('#kindrichProjectMonitoring');
    const normalizedDates = await page.evaluate(() => {
      const monitor = window.kindrichProjectMonitoring;
      const millis = Date.UTC(2026, 11, 10);
      return [
        monitor.normalizeDate({toMillis:()=>millis}),
        monitor.normalizeDate({toDate:()=>new Date(millis)}),
        monitor.normalizeDate({seconds:Math.floor(millis/1000),nanoseconds:0}),
        monitor.normalizeDate(new Date(millis)),
        monitor.normalizeDate('2026-12-10T00:00:00Z'),
        monitor.normalizeDate('2026-12-10'),
        monitor.normalizeDate(Math.floor(millis/1000)),
        monitor.normalizeDate(millis),
        monitor.normalizeDate(null),
        monitor.normalizeDate(undefined),
        monitor.normalizeDate('not-a-date')
      ];
    });
    assert.deepEqual(normalizedDates.slice(0, 8), Array(8).fill('2026-12-10'), 'all supported timestamp forms normalize consistently');
    assert.deepEqual(normalizedDates.slice(8), ['', '', ''], 'missing and invalid timestamps are safe');
    await page.waitForSelector('[data-kindrich-monitor-toggle]');
    await page.waitForTimeout(80);
    assert.equal(await page.locator('#kindrichMonitorDetails').isVisible(), false, 'monitor details are collapsed by default');
    await page.click('[data-kindrich-monitor-toggle]');
    assert.equal(await page.locator('#kindrichMonitorDetails').isVisible(), true, 'monitor details can be expanded');
    assert.match(await page.locator('#kindrichProjectMonitoring').innerText(),/1\/2 complied/);
    assert.match(await page.locator('#kindrichProjectMonitoring').innerText(),/Upcoming|Approaching/);
    assert.equal(await page.locator('.kindrich-simple-document').count(), 2, 'expanded monitor renders the document checklist');
    assert.equal(await page.locator('.kindrich-simple-retention-grid').count(), 1, 'expanded monitor renders compact retention details');
    assert.equal(await page.locator('.kindrich-monitor-compact-summary').count(), 0, 'collapsed summary cards are removed');
    await page.click('[data-kindrich-monitor-toggle]');
    assert.equal(await page.locator('#kindrichMonitorDetails').isVisible(), false, 'monitor details can be collapsed');
    const documentsTab = page.locator('.records-panel .tabs .tab').filter({hasText:'Documents'}).first();
    if (await documentsTab.count()) {
      await documentsTab.click();
      await page.waitForSelector('.compliance-documents-table');
      assert.equal(await page.locator('.compliance-documents-table [data-compliance-check]').count(), 2, 'dedicated document compliance tab remains available');
    }
    await page.click('#back');
    await page.locator('.project-card-title[data-project="qa-b"]').click();
    await page.waitForTimeout(80);
    assert.equal(await page.locator('#kindrichProjectMonitoring').count(),0,
      'Projects without retention or checked compliance do not show the monitor');
    await page.click('#back');
    await page.locator('.project-card-title[data-project="qa-a"]').click();
    await page.waitForSelector('#kindrichProjectMonitoring');
    assert.equal(await page.locator('[data-kindrich-monitor-toggle]').getAttribute('aria-expanded'), 'false', 'opening a project resets monitoring to collapsed');
    assert.equal(await page.locator('.detail-summary [data-collection-difference-card]').count(),1,
      'Collected vs Expenses Difference remains available in project details');
    await page.click('.kr-breakdown-toggle');
    assert.equal(await page.locator('#krCostCards').isVisible(),false);
    await page.click('.kr-breakdown-toggle');
    const tabs = page.locator('.records-panel .tabs .tab');
    const labels = await tabs.evaluateAll(nodes=>nodes.map(x=>x.childNodes[0].textContent.trim()));
    for (const label of labels) {
      const current = tabs.filter({hasText:label}).first();
      await current.click();
      await fits(label);
    }
    await tabs.filter({hasText:'Purchased'}).first().click();
    await page.locator('.records-panel button').filter({hasText:'Add Purchase'}).first().click();
    await page.locator('#modal [name=purchaseQty]').fill('2');
    await page.locator('#modal [name=purchaseCost]').fill('123.456');
    assert.equal(Number(await page.locator('#modal [name=purchaseAmount]').inputValue()),246.912);
    await page.locator('#modal [type=submit]').click();
    await page.waitForFunction(()=>db.purchases.some(record=>record.qty===2 && record.unitCost===123.456));
    await page.waitForFunction(()=>window.qaPurchase?.unitCost===123.456);
    await page.setViewportSize({width:1024,height:768});
    await page.click('#themeToggle');
    const modules = await page.locator('#nav [data-nav]').evaluateAll(nodes=>nodes.map(x=>x.dataset.nav));
    for (const key of modules) {
      await go(key);
      await fits(key);
    }
    await go('dashboard');
    await hasProfit();
    await page.click('#krNotifications summary');
    await page.locator('#krNoticeList button').first().click();
    assert.equal(await page.evaluate(()=>document.querySelector('#nav .active').dataset.nav),'approval');
    await page.click('.account-actions summary');
    assert.ok(await page.locator('#logout').isVisible());
    await page.keyboard.press('Escape');
    await page.click('#asideToggle');
    await page.selectOption('#company','trading');
    await hasProfit();
    for (const width of [2560,1280,768,390]) {
      await page.setViewportSize({width,height:850});
      await fits(width+'px');
    }
    await page.evaluate(()=>{company='finebuild';page='projects';render()});
    await page.locator('.project-card-title[data-project="123"]').click();
    assert.equal(await page.locator('.project-summary h3').innerText(),'Legacy numeric project');
    assert.deepEqual(errors,[]);
    const performanceReport = await page.evaluate(()=>window.kindrichPerformanceReport?.());
    const sorted = navigationTimings.slice().sort((a,b)=>a-b);
    const median = sorted.length ? sorted[Math.floor(sorted.length/2)] : 0;
    const p95 = sorted.length ? sorted[Math.min(sorted.length-1,Math.ceil(sorted.length*.95)-1)] : 0;
    console.log(JSON.stringify({navigationSamples:navigationTimings.length,navigationMedianMs:median,navigationP95Ms:p95,performanceReport}));
    console.log('Verified '+modules.length+' modules, '+labels.length+' project tabs, purchase entry, dashboard totals, and responsive layouts.');
  } finally {
    await browser.close();
  }
}
run().catch(error=>{console.error(error);process.exitCode=1});
