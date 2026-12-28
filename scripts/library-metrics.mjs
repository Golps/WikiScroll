// The Node clock starts at process launch. Read it only at phase boundaries.
// maxRSS is the OS high-water mark, including native allocations like zlib.
export function libraryMetrics(lang, build, now = () => performance.now()) {
  const phaseMs = {};
  let phase = 'setup', since = 0;
  function begin(next) {
    const at = Math.round(now());
    phaseMs[phase] = at - since;
    phase = next;
    since = at;
  }
  function finish(result) {
    begin(null);
    const {maxRSS, userCPUTime, systemCPUTime} = process.resourceUsage();
    const metrics = {
      lang, build, node: process.version, commit: process.env.GITHUB_SHA,
      builderStatus: result ? 'success' : 'failed', elapsedMs: since, peakRssKiB: maxRSS,
      userCpuMs: Math.round(userCPUTime / 1000), systemCpuMs: Math.round(systemCPUTime / 1000), phaseMs,
    };
    const download = process.env.LIBRARY_DOWNLOAD_SECONDS;
    if (/^\d+$/.test(download)) metrics.downloadSeconds = Number(download);
    if (result) {
      metrics.pages = result.pages;
      metrics.cards = result.cards;
      metrics.shards = result.files;
      // Match the historical interval from "Reading articles" through image checks.
      metrics.processingMs = phaseMs.articlesAndPacking + phaseMs.checks;
      if (metrics.processingMs) metrics.pagesPerSecond = Math.round(metrics.pages * 1000 / metrics.processingMs);
    }
    return metrics;
  }
  return {begin, finish};
}

export function reportMetrics(metrics) {
  const seconds = ms => (ms / 1000).toFixed(3);
  const {lang, build, builderStatus, elapsedMs, peakRssKiB, phaseMs} = metrics;
  console.log(`\n### Library builder · ${lang} · ${build} · ${builderStatus}\n`);
  console.log(`Peak RSS **${(peakRssKiB / 1024).toFixed(1)} MiB** · Elapsed **${seconds(elapsedMs)} s**\n`);
  if (metrics.downloadSeconds !== undefined) console.log(`Input downloads before the builder took ${metrics.downloadSeconds} s.\n`);
  console.log('| Phase | Seconds |\n| --- | ---: |');
  for (const [phase, ms] of Object.entries(phaseMs)) {
    const name = phase.replace(/[A-Z]/g, letter => ' ' + letter.toLowerCase());
    console.log(`| ${name} | ${seconds(ms)} |`);
  }
  console.log('\nLIBRARY_METRICS ' + JSON.stringify(metrics));
}
