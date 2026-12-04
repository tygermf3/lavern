[35msrc/api/agent-builder/firm-analyzer.ts[m[36m:[m[32m243[m[36m:[m    [1;31mtimeout[mMs: 240_000,
[35msrc/api/agent-builder/firm-analyzer.ts[m[36m:[m[32m459[m[36m:[m    [1;31mtimeout[mMs: 60_000,
[35msrc/api/agent-builder/firm-scraper.ts[m[36m:[m[32m8[m[36m:[m *  - 12 s per-fetch [1;31mtimeout[m
[35msrc/api/agent-builder/firm-scraper.ts[m[36m:[m[32m20[m[36m:[mconst FETCH_[1;31mTIMEOUT[m_MS = 12_000;
[35msrc/api/agent-builder/firm-scraper.ts[m[36m:[m[32m121[m[36m:[m  const controller = new [1;31mAbortController[m();
[35msrc/api/agent-builder/firm-scraper.ts[m[36m:[m[32m122[m[36m:[m  const timer = set[1;31mTimeout[m(() => controller.abort(), FETCH_[1;31mTIMEOUT[m_MS);
[35msrc/api/agent-builder/firm-scraper.ts[m[36m:[m[32m190[m[36m:[m      throw new ScrapeError('fetch_failed', `Fetch timed out after ${FETCH_[1;31mTIMEOUT[m_MS}ms.`);
[35msrc/api/agent-builder/firm-scraper.ts[m[36m:[m[32m194[m[36m:[m    clear[1;31mTimeout[m(timer);
[35msrc/api/agent-builder/og-image.ts[m[36m:[m[32m360[m[36m:[m  const res = await fetch(url, { signal: [1;31mAbortSignal[m.[1;31mtimeout[m(8000) });
[35msrc/api/agent-builder/team-og-image.ts[m[36m:[m[32m334[m[36m:[m  const res = await fetch(url, { signal: [1;31mAbortSignal[m.[1;31mtimeout[m(8000) });
[35msrc/api/intake/auto-brief.ts[m[36m:[m[32m35[m[36m:[mconst REQUEST_[1;31mTIMEOUT[m_MS = 45_000;
[35msrc/api/intake/auto-brief.ts[m[36m:[m[32m135[m[36m:[m    [1;31mtimeout[mMs: REQUEST_[1;31mTIMEOUT[m_MS,
[35msrc/api/routes/agent-builder.ts[m[36m:[m[32m117[m[36m:[m    // and browser idle-[1;31mtimeout[ms don't kill the connection during the long
[35msrc/api/routes/agent-builder.ts[m[36m:[m[32m167[m[36m:[m      await new Promise(r => set[1;31mTimeout[m(r, 700));
[35msrc/api/routes/agent-builder.ts[m[36m:[m[32m174[m[36m:[m        await new Promise(r => set[1;31mTimeout[m(r, 350));
[35msrc/api/routes/auth-routes.ts[m[36m:[m[32m255[m[36m:[m      await new Promise(r => set[1;31mTimeout[m(r, 80 + Math.random() * 40));
[35msrc/api/routes/auth-routes.ts[m[36m:[m[32m485[m[36m:[m      await new Promise(resolve => set[1;31mTimeout[m(resolve, MIN_RESPONSE_MS - elapsed));
[35msrc/api/routes/engage.ts[m[36m:[m[32m165[m[36m:[m    const controller = new [1;31mAbortController[m();
[35msrc/api/routes/engage.ts[m[36m:[m[32m166[m[36m:[m    const [1;31mtimeout[m = set[1;31mTimeout[m(() => controller.abort(), 10_000); // 10s [1;31mtimeout[m
[35msrc/api/routes/engage.ts[m[36m:[m[32m195[m[36m:[m      clear[1;31mTimeout[m([1;31mtimeout[m);
[35msrc/api/routes/engage.ts[m[36m:[m[32m359[m[36m:[m  { maxRetries = 3, baseDelayMs = 1000, [1;31mtimeout[mMs = 30_000 } = {},
[35msrc/api/routes/engage.ts[m[36m:[m[32m362[m[36m:[m    const controller = new [1;31mAbortController[m();
[35msrc/api/routes/engage.ts[m[36m:[m[32m363[m[36m:[m    const [1;31mtimeout[m = set[1;31mTimeout[m(() => controller.abort(), [1;31mtimeout[mMs);
[35msrc/api/routes/engage.ts[m[36m:[m[32m373[m[36m:[m      clear[1;31mTimeout[m([1;31mtimeout[m);
[35msrc/api/routes/engage.ts[m[36m:[m[32m377[m[36m:[m      clear[1;31mTimeout[m([1;31mtimeout[m);
[35msrc/api/routes/engage.ts[m[36m:[m[32m378[m[36m:[m      // Network error or [1;31mtimeout[m: fall through to retry
[35msrc/api/routes/engage.ts[m[36m:[m[32m382[m[36m:[m      await new Promise(r => set[1;31mTimeout[m(r, delay));
[35msrc/api/routes/engage.ts[m[36m:[m[32m536[m[36m:[m      // Use a generous [1;31mtimeout[m: 5 minutes default
[35msrc/api/routes/engage.ts[m[36m:[m[32m537[m[36m:[m      const [1;31mtimeout[mMs = 5 * 60 * 1000;
[35msrc/api/routes/engage.ts[m[36m:[m[32m540[m[36m:[m        waitForSessionCompletion(session, [1;31mtimeout[mMs),
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1188[m[36m:[m        [1;31mtimeout[mMs: 300_000, // longer for local
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1347[m[36m:[m        // one attempt with a real deadline — a [1;31mtimeout[m is never retried here.
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1349[m[36m:[m        [1;31mtimeout[mMs: 300_000,
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1420[m[36m:[m  //   M11 — 90s [1;31mtimeout[m to give up before reverse proxies kill the request.
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1539[m[36m:[m      // retry policy then multiplied a single [1;31mtimeout[m into a 5–6 minute wait
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1550[m[36m:[m        [1;31mtimeout[mMs: isLocal ? 600_000 : 300_000,
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1589[m[36m:[m      // M17: keep stack traces server-side. But surface *[1;31mtimeout[m* failures
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1594[m[36m:[m      const is[1;31mTimeout[m = /[1;31mtimeout[m|timed out|aborted/i.test(message);
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1595[m[36m:[m      if (is[1;31mTimeout[m) {
[35msrc/api/routes/sessions.ts[m[36m:[m[32m1598[m[36m:[m          code: 'REVISION_[1;31mTIMEOUT[m',
[35msrc/api/routes/verify.ts[m[36m:[m[32m116[m[36m:[m      const [1;31mtimeout[mMs = 5 * 60 * 1000;
[35msrc/api/routes/verify.ts[m[36m:[m[32m118[m[36m:[m        waitForSessionCompletion(session, [1;31mtimeout[mMs),
[35msrc/api/routes/well-known.ts[m[36m:[m[32m256[m[36m:[m                  contentUrl: { type: 'string', format: 'uri', description: 'URL to fetch document content from (10s [1;31mtimeout[m, 100KB limit).' },
[35msrc/api/server.ts[m[36m:[m[32m729[m[36m:[m    set[1;31mTimeout[m(() => { uncaughtCount = Math.max(0, uncaughtCount - 1); }, UNCAUGHT_RESET_MS);
[35msrc/api/ws-handler.ts[m[36m:[m[32m11[m[36m:[m * - Periodic zombie connection sweep (90s no-pong [1;31mtimeout[m)
[35msrc/api/ws-handler.ts[m[36m:[m[32m41[m[36m:[mconst ZOMBIE_[1;31mTIMEOUT[m_MS = 90_000; // 90 seconds without pong
[35msrc/api/ws-handler.ts[m[36m:[m[32m46[m[36m:[m    if (now - state.lastPongAt > ZOMBIE_[1;31mTIMEOUT[m_MS) {
[35msrc/api/ws-handler.ts[m[36m:[m[32m120[m[36m:[m  const HEARTBEAT_[1;31mTIMEOUT[m_MS = 60_000;
[35msrc/api/ws-handler.ts[m[36m:[m[32m136[m[36m:[m    if (Date.now() - state.lastPongAt > HEARTBEAT_[1;31mTIMEOUT[m_MS) {
[35msrc/api/ws-handler.ts[m[36m:[m[32m137[m[36m:[m      // No pong received within [1;31mtimeout[m — terminate dead connection
[35msrc/api/ws-handler.ts[m[36m:[m[32m207[m[36m:[m  let pendingTimer: ReturnType<typeof set[1;31mTimeout[m> | null = null;
[35msrc/api/ws-handler.ts[m[36m:[m[32m255[m[36m:[m    pendingTimer = set[1;31mTimeout[m(playNext, delay);
[35msrc/api/ws-handler.ts[m[36m:[m[32m261[m[36m:[m    if (pendingTimer) { clear[1;31mTimeout[m(pendingTimer); pendingTimer = null; }
[35msrc/assembly/document-assembler.ts[m[36m:[m[32m203[m[36m:[m      [1;31mtimeout[mMs: 30_000,
[35msrc/assembly/document-assembler.ts[m[36m:[m[32m409[m[36m:[m        [1;31mtimeout[mMs: 300_000,
[35msrc/assembly/document-assembler.ts[m[36m:[m[32m558[m[36m:[m      await new Promise(r => set[1;31mTimeout[m(r, delayMs));
[35msrc/assembly/document-assembler.ts[m[36m:[m[32m708[m[36m:[m    [1;31mtimeout[mMs: 300_000,
[35msrc/assembly/format-converter.ts[m[36m:[m[32m1527[m[36m:[m      await page.setContent(html, { waitUntil: 'load', [1;31mtimeout[m: 15_000 });
[35msrc/claw/curator.ts[m[36m:[m[32m59[m[36m:[m  [1;31mtimeout[mMs: number;
[35msrc/claw/curator.ts[m[36m:[m[32m69[m[36m:[m  const [1;31mtimeout[mMs = config.claw.curator[1;31mTimeout[mMs;
[35msrc/claw/curator.ts[m[36m:[m[32m70[m[36m:[m  return { baseUrl, modelName, [1;31mtimeout[mMs };
[35msrc/claw/curator.ts[m[36m:[m[32m92[m[36m:[m    signal: [1;31mAbortSignal[m.[1;31mtimeout[m(cfg.[1;31mtimeout[mMs),
[35msrc/claw/daemon-systemd.ts[m[36m:[m[32m208[m[36m:[m      set[1;31mTimeout[m(() => process.exit(0), 2000).unref();
[35msrc/claw/daemon.ts[m[36m:[m[32m279[m[36m:[m      set[1;31mTimeout[m(() => process.exit(0), 2000).unref();
[35msrc/claw/hybrid-analysis.ts[m[36m:[m[32m287[m[36m:[m      }, { [1;31mtimeout[m: 240_000, maxRetries: 1 });
[35msrc/claw/index.ts[m[36m:[m[32m288[m[36m:[m      const controller = new [1;31mAbortController[m();
[35msrc/claw/index.ts[m[36m:[m[32m289[m[36m:[m      const t = set[1;31mTimeout[m(() => controller.abort(), 3000);
[35msrc/claw/index.ts[m[36m:[m[32m291[m[36m:[m      clear[1;31mTimeout[m(t);
[35msrc/claw/index.ts[m[36m:[m[32m866[m[36m:[m      const controller = new [1;31mAbortController[m();
[35msrc/claw/index.ts[m[36m:[m[32m867[m[36m:[m      const t = set[1;31mTimeout[m(() => controller.abort(), 3000);
[35msrc/claw/index.ts[m[36m:[m[32m869[m[36m:[m      clear[1;31mTimeout[m(t);
[35msrc/claw/inference.ts[m[36m:[m[32m128[m[36m:[m    [1;31mtimeout[mMs: 60_000,
[35msrc/claw/local-analysis.ts[m[36m:[m[32m343[m[36m:[m  [1;31mtimeout[mMs: number;
[35msrc/claw/local-analysis.ts[m[36m:[m[32m359[m[36m:[m  const [1;31mtimeout[mMs = config.claw.local[1;31mTimeout[mMs;
[35msrc/claw/local-analysis.ts[m[36m:[m[32m360[m[36m:[m  return { baseUrl, modelName, [1;31mtimeout[mMs };
[35msrc/claw/local-analysis.ts[m[36m:[m[32m382[m[36m:[m    signal: [1;31mAbortSignal[m.[1;31mtimeout[m(cfg.[1;31mtimeout[mMs),
[35msrc/claw/notify.ts[m[36m:[m[32m89[m[36m:[m        signal: [1;31mAbortSignal[m.[1;31mtimeout[m(5000),
[35msrc/claw/notify.ts[m[36m:[m[32m93[m[36m:[m      // Network error or [1;31mtimeout[m — fall through to retry
[35msrc/claw/notify.ts[m[36m:[m[32m96[m[36m:[m      await new Promise(r => set[1;31mTimeout[m(r, Math.min(1000 * Math.pow(2, attempt), 30_000)));
[35msrc/claw/notify.ts[m[36m:[m[32m116[m[36m:[m    ], { [1;31mtimeout[m: 3000, stdio: 'ignore' });
[35msrc/claw/processor.ts[m[36m:[m[32m430[m[36m:[m      await new Promise(resolve => set[1;31mTimeout[m(resolve, 5000));
[35msrc/claw/telegram-bot.ts[m[36m:[m[32m133[m[36m:[mlet pollTimer: ReturnType<typeof set[1;31mTimeout[m> | null = null;
[35msrc/claw/telegram-bot.ts[m[36m:[m[32m160[m[36m:[m    const url = `https://api.telegram.org/bot${token}/getUpdates?offset=${lastUpdateId + 1}&[1;31mtimeout[m=30&allowed_updates=["message"]`;
[35msrc/claw/telegram-bot.ts[m[36m:[m[32m161[m[36m:[m    const res = await fetch(url, { signal: [1;31mAbortSignal[m.[1;31mtimeout[m(35_000) });
[35msrc/claw/telegram-bot.ts[m[36m:[m[32m191[m[36m:[m    // [1;31mTimeout[m or network error — normal during long polling
[35msrc/claw/telegram-bot.ts[m[36m:[m[32m192[m[36m:[m    if (!(err instanceof Error && err.name === '[1;31mTimeout[mError')) {
[35msrc/claw/telegram-bot.ts[m[36m:[m[32m205[m[36m:[m      await new Promise(resolve => { pollTimer = set[1;31mTimeout[m(resolve, 1000); });
[35msrc/claw/telegram-bot.ts[m[36m:[m[32m232[m[36m:[m    clear[1;31mTimeout[m(pollTimer);
[35msrc/claw/watcher.ts[m[36m:[m[32m41[m[36m:[m  private debounceTimers = new Map<string, ReturnType<typeof set[1;31mTimeout[m>>();
[35msrc/claw/watcher.ts[m[36m:[m[32m106[m[36m:[m          if (existing) clear[1;31mTimeout[m(existing);
[35msrc/claw/watcher.ts[m[36m:[m[32m108[m[36m:[m          this.debounceTimers.set(full, set[1;31mTimeout[m(() => {
[35msrc/claw/watcher.ts[m[36m:[m[32m133[m[36m:[m      clear[1;31mTimeout[m(timer);
[35msrc/claw/watchman.ts[m[36m:[m[32m89[m[36m:[m  [1;31mtimeout[mMs: number;
[35msrc/claw/watchman.ts[m[36m:[m[32m99[m[36m:[m  // Watchman is small and fast — keep the [1;31mtimeout[m tight so a hung Ollama
[35msrc/claw/watchman.ts[m[36m:[m[32m101[m[36m:[m  const [1;31mtimeout[mMs = config.claw.watchman[1;31mTimeout[mMs;
[35msrc/claw/watchman.ts[m[36m:[m[32m102[m[36m:[m  return { baseUrl, modelName, [1;31mtimeout[mMs };
[35msrc/claw/watchman.ts[m[36m:[m[32m131[m[36m:[m      signal: [1;31mAbortSignal[m.[1;31mtimeout[m(cfg.[1;31mtimeout[mMs),
[35msrc/claw/watchman.ts[m[36m:[m[32m158[m[36m:[m    [1;31mtimeout[mMs: 60_000,
[35msrc/config.ts[m[36m:[m[32m289[m[36m:[m  /** Webhook gate [1;31mtimeout[m in ms (default: 30s) */
[35msrc/config.ts[m[36m:[m[32m290[m[36m:[m  gateWebhook[1;31mTimeout[mMs: safeInt(process.env.SHEM_GATE_WEBHOOK_[1;31mTIMEOUT[m_MS, 30_000),
[35msrc/config.ts[m[36m:[m[32m350[m[36m:[m    /** Curator LLM call [1;31mtimeout[m in ms (default: 2 min) */
[35msrc/config.ts[m[36m:[m[32m351[m[36m:[m    curator[1;31mTimeout[mMs: safeInt(process.env.LAVERN_CLAW_CURATOR_[1;31mTIMEOUT[m_MS, 120_000),
[35msrc/config.ts[m[36m:[m[32m352[m[36m:[m    /** Watchman LLM call [1;31mtimeout[m in ms (default: 60s) */
[35msrc/config.ts[m[36m:[m[32m353[m[36m:[m    watchman[1;31mTimeout[mMs: safeInt(process.env.LAVERN_CLAW_WATCHMAN_[1;31mTIMEOUT[m_MS, 60_000),
[35msrc/config.ts[m[36m:[m[32m354[m[36m:[m    /** Per-clause Reader LLM call [1;31mtimeout[m in ms (default: 15 min for the big fan-outs) */
[35msrc/config.ts[m[36m:[m[32m355[m[36m:[m    local[1;31mTimeout[mMs: safeInt(process.env.LAVERN_CLAW_LOCAL_[1;31mTIMEOUT[m_MS, 900_000),
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m9[m[36m:[m *   - Degrades gracefully ([1;31mtimeout[ms/rate-limits return a clean error, never hang)
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m21[m[36m:[mconst DEFAULT_[1;31mTIMEOUT[m_MS = 15_000;
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m93[m[36m:[m  [1;31mtimeout[mMs?: number;
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m110[m[36m:[m  const controller = new [1;31mAbortController[m();
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m111[m[36m:[m  const timer = set[1;31mTimeout[m(() => controller.abort(), opts.[1;31mtimeout[mMs ?? DEFAULT_[1;31mTIMEOUT[m_MS);
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m127[m[36m:[m    clear[1;31mTimeout[m(timer);
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m149[m[36m:[m  opts: { [1;31mtimeout[mMs?: number } = {},
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m155[m[36m:[m  const controller = new [1;31mAbortController[m();
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m156[m[36m:[m  const timer = set[1;31mTimeout[m(() => controller.abort(), opts.[1;31mtimeout[mMs ?? DEFAULT_[1;31mTIMEOUT[m_MS);
[35msrc/connectors/courtlistener.ts[m[36m:[m[32m182[m[36m:[m    clear[1;31mTimeout[m(timer);
[35msrc/db/database.ts[m[36m:[m[32m38[m[36m:[m  // billing updates) without a busy_[1;31mtimeout[m, SQLite throws SQLITE_BUSY
[35msrc/db/database.ts[m[36m:[m[32m40[m[36m:[m  db.pragma('busy_[1;31mtimeout[m = 5000');
[35msrc/db/database.ts[m[36m:[m[32m859[m[36m:[m    ? (session.haltReason?.includes('[1;31mtimeout[m') ? 'failed' : 'halted')
[35msrc/email/send.ts[m[36m:[m[32m38[m[36m:[m  return name.includes('rate_limit') || name.includes('[1;31mtimeout[m');
[35msrc/email/send.ts[m[36m:[m[32m127[m[36m:[m          await new Promise(r => set[1;31mTimeout[m(r, RETRY_DELAYS_MS[attempt - 1]));
[35msrc/email/send.ts[m[36m:[m[32m143[m[36m:[m        await new Promise(r => set[1;31mTimeout[m(r, RETRY_DELAYS_MS[attempt - 1]));
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m134[m[36m:[m    timer: ReturnType<typeof set[1;31mTimeout[m> | null;
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m148[m[36m:[m  /** Gate [1;31mtimeout[m in ms. Default 5 minutes. Set to 0 to disable. */
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m149[m[36m:[m  private [1;31mtimeout[mMs: number;
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m151[m[36m:[m  constructor([1;31mtimeout[mMs = 5 * 60 * 1000) {
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m152[m[36m:[m    this.[1;31mtimeout[mMs = [1;31mtimeout[mMs;
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m159[m[36m:[m      if (this.pendingGate.timer) clear[1;31mTimeout[m(this.pendingGate.timer);
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m167[m[36m:[m      const timer = this.[1;31mtimeout[mMs > 0
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m168[m[36m:[m        ? set[1;31mTimeout[m(() => {
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m169[m[36m:[m            logger.warn('Gate [1;31mtimeout[m — rejecting for safety', { [1;31mtimeout[mSec: this.[1;31mtimeout[mMs / 1000, gateType: request.gateType });
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m173[m[36m:[m                notes: `Gate timed out — rejected for safety. No human response within ${Math.round(this.[1;31mtimeout[mMs / 60000)} minutes.`,
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m179[m[36m:[m          }, this.[1;31mtimeout[mMs)
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m180[m[36m:[m        : null; // no timer when [1;31mtimeout[m disabled
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m230[m[36m:[m    if (this.pendingGate.timer) clear[1;31mTimeout[m(this.pendingGate.timer);
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m242[m[36m:[m      if (this.pendingGate.timer) clear[1;31mTimeout[m(this.pendingGate.timer);
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m276[m[36m:[m  private [1;31mtimeout[mMs: number;
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m279[m[36m:[m  constructor(callbackUrl: string, [1;31mtimeout[mMs = config.gateWebhook[1;31mTimeout[mMs) {
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m281[m[36m:[m    this.[1;31mtimeout[mMs = [1;31mtimeout[mMs;
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m298[m[36m:[m      const controller = new [1;31mAbortController[m();
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m299[m[36m:[m      const [1;31mtimeout[m = set[1;31mTimeout[m(() => controller.abort(), this.[1;31mtimeout[mMs);
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m322[m[36m:[m        clear[1;31mTimeout[m([1;31mtimeout[m);
[35msrc/gates/gate-resolver.ts[m[36m:[m[32m335[m[36m:[m      clear[1;31mTimeout[m([1;31mtimeout[m);
[35msrc/hooks/audit-logger.ts[m[36m:[m[32m47[m[36m:[m    _options: { signal: [1;31mAbortSignal[m }
[35msrc/hooks/audit-logger.ts[m[36m:[m[32m115[m[36m:[m    _options: { signal: [1;31mAbortSignal[m }
[35msrc/hooks/audit-logger.ts[m[36m:[m[32m162[m[36m:[m    _options: { signal: [1;31mAbortSignal[m }
[35msrc/hooks/cost-tracker.ts[m[36m:[m[32m69[m[36m:[m    _options: { signal: [1;31mAbortSignal[m }
[35msrc/hooks/cost-tracker.ts[m[36m:[m[32m83[m[36m:[m        await new Promise(resolve => set[1;31mTimeout[m(resolve, 2000));
[35msrc/hooks/cost-tracker.ts[m[36m:[m[32m91[m[36m:[m        return { continue: false, stopReason: 'Session halted after 5-minute pause [1;31mtimeout[m' };
[35msrc/hooks/cost-tracker.ts[m[36m:[m[32m100[m[36m:[m    _options: { signal: [1;31mAbortSignal[m }
[35msrc/hooks/human-gate.ts[m[36m:[m[32m18[m[36m:[m    _options: { signal: [1;31mAbortSignal[m }
[35msrc/index.ts[m[36m:[m[32m88[m[36m:[m        const controller = new [1;31mAbortController[m();
[35msrc/index.ts[m[36m:[m[32m89[m[36m:[m        const t = set[1;31mTimeout[m(() => controller.abort(), 3000);
[35msrc/index.ts[m[36m:[m[32m91[m[36m:[m        clear[1;31mTimeout[m(t);
[35msrc/mcp/tools/document-checks.ts[m[36m:[m[32m347[m[36m:[m          let deadlineTimer: ReturnType<typeof set[1;31mTimeout[m> | undefined;
[35msrc/mcp/tools/document-checks.ts[m[36m:[m[32m348[m[36m:[m          const deadline = new Promise<void>(resolve => { deadlineTimer = set[1;31mTimeout[m(resolve, QUORUM_DEADLINE_MS); });
[35msrc/mcp/tools/document-checks.ts[m[36m:[m[32m350[m[36m:[m          clear[1;31mTimeout[m(deadlineTimer);
[35msrc/mcp/tools/memory-system.ts[m[36m:[m[32m213[m[36m:[m          await new Promise(r => set[1;31mTimeout[m(r, 50));
[35msrc/orchestration/dissent.ts[m[36m:[m[32m99[m[36m:[m    const [1;31mtimeout[m = /fable/.test(m.model) ? 120_000 : 60_000;
[35msrc/orchestration/dissent.ts[m[36m:[m[32m102[m[36m:[m      { [1;31mtimeout[m, maxRetries: 1 },
[35msrc/orchestration/dissent.ts[m[36m:[m[32m114[m[36m:[m    const res = await mistralChat({ model: m.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], maxTokens: 1024, [1;31mtimeout[mMs: 60_000 });
[35msrc/orchestration/dissent.ts[m[36m:[m[32m117[m[36m:[m  const res = await localChat({ model: m.model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], maxTokens: 1024, [1;31mtimeout[mMs: 120_000 });
[35msrc/orchestration/resolution.ts[m[36m:[m[32m95[m[36m:[m      const res = await searchCaseLaw(question, { maxResults: 2, [1;31mtimeout[mMs: 10_000 });
[35msrc/permissions/dynamic-permissions.ts[m[36m:[m[32m183[m[36m:[m      signal: [1;31mAbortSignal[m;
[35msrc/providers/cross-provider-chat.ts[m[36m:[m[32m105[m[36m:[m  /** Optional [1;31mtimeout[m override (ms). Default 120s for cloud, 240s for local. */
[35msrc/providers/cross-provider-chat.ts[m[36m:[m[32m106[m[36m:[m  [1;31mtimeout[mMs?: number;
[35msrc/providers/cross-provider-chat.ts[m[36m:[m[32m203[m[36m:[m      [1;31mtimeout[mMs: opts.[1;31mtimeout[mMs ?? 240_000,
[35msrc/providers/cross-provider-chat.ts[m[36m:[m[32m219[m[36m:[m      [1;31mtimeout[mMs: opts.[1;31mtimeout[mMs,
[35msrc/providers/cross-provider-chat.ts[m[36m:[m[32m264[m[36m:[m  // on a long document, where a single [1;31mtimeout[m is genuine, not transient).
[35msrc/providers/cross-provider-chat.ts[m[36m:[m[32m269[m[36m:[m  // where a single [1;31mtimeout[m is genuine, not transient).
[35msrc/providers/cross-provider-chat.ts[m[36m:[m[32m272[m[36m:[m      [1;31mtimeout[m: opts.[1;31mtimeout[mMs ?? 120_000,
[35msrc/providers/local.ts[m[36m:[m[32m60[m[36m:[m    const controller = new [1;31mAbortController[m();
[35msrc/providers/local.ts[m[36m:[m[32m61[m[36m:[m    const t = set[1;31mTimeout[m(() => controller.abort(), 4000);
[35msrc/providers/local.ts[m[36m:[m[32m63[m[36m:[m    clear[1;31mTimeout[m(t);
[35msrc/providers/local.ts[m[36m:[m[32m98[m[36m:[m  /** Optional override for request [1;31mtimeout[m in ms. Local models can be slow. */
[35msrc/providers/local.ts[m[36m:[m[32m99[m[36m:[m  [1;31mtimeout[mMs?: number;
[35msrc/providers/local.ts[m[36m:[m[32m127[m[36m:[m    [1;31mtimeout[m: options.[1;31mtimeout[mMs ?? 240_000,        // 4-min ceiling — local 26B can be slow
[35msrc/providers/managed-agents/client.ts[m[36m:[m[32m19[m[36m:[m  /** Per-request [1;31mtimeout[m; long-running SSE is handled separately. */
[35msrc/providers/managed-agents/client.ts[m[36m:[m[32m20[m[36m:[m  [1;31mtimeout[mMs?: number;
[35msrc/providers/mistral.ts[m[36m:[m[32m23[m[36m:[mconst DEFAULT_[1;31mTIMEOUT[m_MS = 120_000;
[35msrc/providers/mistral.ts[m[36m:[m[32m41[m[36m:[m    msg.includes('[1;31mtimeout[m') ||
[35msrc/providers/mistral.ts[m[36m:[m[32m104[m[36m:[m  /** Per-request [1;31mtimeout[m in ms. Defaults to 120s. */
[35msrc/providers/mistral.ts[m[36m:[m[32m105[m[36m:[m  [1;31mtimeout[mMs?: number;
[35msrc/providers/mistral.ts[m[36m:[m[32m127[m[36m:[m  const [1;31mtimeout[mMs = options.[1;31mtimeout[mMs ?? DEFAULT_[1;31mTIMEOUT[m_MS;
[35msrc/providers/mistral.ts[m[36m:[m[32m142[m[36m:[m    const controller = new [1;31mAbortController[m();
[35msrc/providers/mistral.ts[m[36m:[m[32m143[m[36m:[m    const timer = set[1;31mTimeout[m(() => controller.abort(), [1;31mtimeout[mMs);
[35msrc/providers/mistral.ts[m[36m:[m[32m156[m[36m:[m      await new Promise(resolve => set[1;31mTimeout[m(resolve, delay));
[35msrc/providers/mistral.ts[m[36m:[m[32m158[m[36m:[m      clear[1;31mTimeout[m(timer);
[35msrc/session/session-manager.ts[m[36m:[m[32m11[m[36m:[m * - 5-minute WebSocket warning before [1;31mtimeout[m
[35msrc/session/session-manager.ts[m[36m:[m[32m12[m[36m:[m * - Stale sessions marked as 'failed' with [1;31mtimeout[m reason
[35msrc/session/session-manager.ts[m[36m:[m[32m67[m[36m:[m    // (TTL warnings, [1;31mtimeout[m notices, source: 'session-manager') must NOT count
[35msrc/session/session-manager.ts[m[36m:[m[32m184[m[36m:[m    // If assembly is running, don't evict — and don't emit a [1;31mtimeout[m error —
[35msrc/session/session-manager.ts[m[36m:[m[32m194[m[36m:[m    // Emit [1;31mtimeout[m event so WebSocket clients get notified
[35msrc/session/session-manager.ts[m[36m:[m[32m243[m[36m:[m      // Phase 0: Send TTL warnings to sessions approaching [1;31mtimeout[m
[35msrc/session/session-manager.ts[m[36m:[m[32m254[m[36m:[m            message: `Session will [1;31mtimeout[m in ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'} of inactivity. Save your work.`,
[35msrc/session/session-state.ts[m[36m:[m[32m166[m[36m:[m  public readonly haltController = new [1;31mAbortController[m();
[35msrc/session/session-waiter.ts[m[36m:[m[32m11[m[36m:[mconst DEFAULT_[1;31mTIMEOUT[m_MS = 5 * 60 * 1000; // 5 minutes
[35msrc/session/session-waiter.ts[m[36m:[m[32m17[m[36m:[m * Rejects on fatal error or [1;31mtimeout[m.
[35msrc/session/session-waiter.ts[m[36m:[m[32m21[m[36m:[m  [1;31mtimeout[mMs = DEFAULT_[1;31mTIMEOUT[m_MS,
[35msrc/session/session-waiter.ts[m[36m:[m[32m24[m[36m:[m    let timer: ReturnType<typeof set[1;31mTimeout[m> | null = null;
[35msrc/session/session-waiter.ts[m[36m:[m[32m27[m[36m:[m      if (timer) clear[1;31mTimeout[m(timer);
[35msrc/session/session-waiter.ts[m[36m:[m[32m51[m[36m:[m    // [1;31mTimeout[m
[35msrc/session/session-waiter.ts[m[36m:[m[32m52[m[36m:[m    timer = set[1;31mTimeout[m(() => {
[35msrc/session/session-waiter.ts[m[36m:[m[32m54[m[36m:[m      reject(new Error(`Session timed out after ${Math.round([1;31mtimeout[mMs / 1000)}s`));
[35msrc/session/session-waiter.ts[m[36m:[m[32m55[m[36m:[m    }, [1;31mtimeout[mMs);
[35msrc/utils/retry-query.ts[m[36m:[m[32m43[m[36m:[m * Catches network errors, [1;31mtimeout[ms, and overloaded errors without a status code.
[35msrc/utils/retry-query.ts[m[36m:[m[32m51[m[36m:[m    msg.includes('[1;31mtimeout[m') ||
[35msrc/utils/retry-query.ts[m[36m:[m[32m146[m[36m:[m      await new Promise(resolve => set[1;31mTimeout[m(resolve, delay));
[35msrc/utils/spend-tracker.ts[m[36m:[m[32m191[m[36m:[m      signal: [1;31mAbortSignal[m.[1;31mtimeout[m(10_000),
[35msrc/utils/with-retry.ts[m[36m:[m[32m36[m[36m:[m    msg.includes('[1;31mtimeout[m') ||
[35msrc/utils/with-retry.ts[m[36m:[m[32m46[m[36m:[m * A client-side request [1;31mtimeout[m (the SDK's APIConnection[1;31mTimeout[mError,
[35msrc/utils/with-retry.ts[m[36m:[m[32m52[m[36m:[mexport function isClient[1;31mTimeout[m(error: unknown): boolean {
[35msrc/utils/with-retry.ts[m[36m:[m[32m54[m[36m:[m  return error.name === 'APIConnection[1;31mTimeout[mError' || /request timed out/i.test(error.message);
[35msrc/utils/with-retry.ts[m[36m:[m[32m58[m[36m:[m  if (isClient[1;31mTimeout[m(error)) return false;
[35msrc/utils/with-retry.ts[m[36m:[m[32m98[m[36m:[m      await new Promise(resolve => set[1;31mTimeout[m(resolve, delay));
