<script lang="ts">
  import Segmented from "./ui/Segmented.svelte";

  import { api, now, fmt, alt, speed, clock, day } from "./data";
  import Symbol from "./ui/Symbol.svelte";
  let { metric }: { metric: boolean } = $props();
  type Row = { ts: number; peak: number; rate: number };
  type Sample = {
    messages: number | null;
    noise: number | null;
    signal: number | null;
    ts: number;
  };
  type Summary = {
    sessions: number;
    aircraft: number;
    highest: number;
    fastest: number;
    longest: number;
  } & Record<
    "types" | "operators" | "registrations" | "altitudes",
    { name: string; count: number }[]
  >;
  let from = $state(day(now() - 7 * 86400)),
    until = $state(day(now()));
  let days = $state(7),
    summary = $state<Summary>(),
    traffic = $state<Row[]>([]),
    samples = $state<Sample[]>([]),
    error = $state(false);
  $effect(() => {
    const ctl = new AbortController();
    const first = days
      ? Math.max(0, now() - days * 86400)
      : Date.parse(from + "T00:00") / 1000;
    const last = days ? now() + 1 : Date.parse(until + "T23:59:59") / 1000 + 1;
    if (!(first < last)) {
      error = true;
      return;
    }
    const query = "?start=" + first + "&end=" + last;
    summary = undefined;
    error = false;
    Promise.all([
      api<Summary>("statistics/summary" + query, ctl.signal),
      api<Row[]>("statistics/traffic" + query, ctl.signal),
      api<Sample[]>("statistics/receiver" + query, ctl.signal),
    ])
      .then(([s, t, r]) => {
        summary = s;
        traffic = t.reverse();
        samples = r;
      })
      .catch(() => {
        if (!ctl.signal.aborted) error = true;
      });
    return () => ctl.abort();
  });
  let daily = $derived.by(() => {
    const peakByDay = new Map<number, number>();
    for (const r of traffic) {
      const t = Math.floor(r.ts / 86400) * 86400;
      peakByDay.set(t, Math.max(r.peak, peakByDay.get(t) || 0));
    }
    if (!traffic.length) return [];
    const last = Math.floor(traffic.at(-1)!.ts / 86400) * 86400;
    const first = Math.max(
      last - 363 * 86400,
      Math.floor(traffic[0].ts / 86400) * 86400,
    );
    return Array.from({ length: (last - first) / 86400 + 1 }, (_, i) => ({
      label: new Date((first + i * 86400) * 1000).toISOString().slice(0, 10),
      peak: peakByDay.get(first + i * 86400),
    }));
  });
  let peak = $derived(Math.max(1, ...traffic.map((t) => t.peak)));
</script>

<main class="stats">
  <div class="max-w-5xl mx-auto">
    <div class="flex justify-between items-center flex-wrap gap-2">
      <h1>Receiver statistics</h1>
      <Segmented
        label="Statistics period"
        bind:value={days}
        options={[
          [1, "Day"],
          [7, "Week"],
          [30, "Month"],
          [365, "Year"],
          [100000, "All time"],
          [0, "Custom"],
        ]}
      />
      {#if !days}<label>
          From<input type="date" bind:value={from} />
        </label><label>
          Through<input type="date" bind:value={until} />
        </label>{/if}
    </div>
    {#if error}<p>
        Statistics unavailable. Try another date range.
      </p>{:else if summary}
      <div class="statCards">
        {#each [["Flight sessions", fmt(summary.sessions)], ["Unique aircraft", fmt(summary.aircraft)], ["Highest altitude", alt(summary.highest, metric)], ["Top speed", speed(summary.fastest, metric)]] as pair}
          <section>
            <p>{pair[0]}</p>
            <strong>{pair[1]}</strong>
          </section>{/each}
      </div>
      <section>
        <h2><Symbol name="bar_chart" />Peak aircraft in reception</h2>
        <p>
          Maximum simultaneous detections by {days
            ? days <= 30
              ? "hour"
              : "day"
            : "reporting interval"}
        </p>
        <div class="bars">
          {#each traffic as t}<div
              title={clock(t.ts, true) + " / " + t.peak + " aircraft"}
              style:height={Math.max(2, (t.peak / peak) * 100) + "%"}
            ></div>{/each}
        </div>
        {#if traffic.length}<small class="flex justify-between gap-4">
            <span>{clock(traffic[0].ts, true)}</span><span class="text-right">
              {clock(traffic.at(-1)!.ts, true)}
            </span>
          </small>{/if}
      </section>
      {#if daily.length > 1}
        <section>
          <h2>Daily activity</h2>
          <p>
            Peak aircraft per UTC day. Showing the most recent {daily.length} days
            in range.
          </p>
          <div class="calendar">
            {#each daily as d}
              <span
                style:background={d.peak == null
                  ? "var(--raised)"
                  : "color-mix(in srgb,var(--accent) " +
                    (14 + (86 * d.peak) / peak) +
                    "%,var(--raised))"}
                title={d.label + " / " + (d.peak ?? "No samples")}
              ></span>
            {/each}
          </div>
          <small>{daily[0].label} to {daily.at(-1)!.label}</small>
        </section>
      {/if}
      <div class="grid sm:grid-cols-2 gap-x-4">
        {#each ["types", "operators", "registrations", "altitudes"] as key}
          <section>
            <h2>
              {key === "altitudes"
                ? "Peak altitude bands (ft)"
                : key === "types"
                  ? "Aircraft types"
                  : key === "registrations"
                    ? "Registrations"
                    : "Operators"}
            </h2>
            {#each summary[key as "types"] as r}<div class="rank">
                <div
                  style:width={(r.count / summary[key as "types"][0].count) *
                    100 +
                    "%"}
                ></div>
                <span>
                  {r.name}{key === "altitudes" ? " to " + (+r.name + 4999) : ""}
                </span><b>{r.count}</b>
              </div>{:else}<p>No observations yet</p>{/each}
          </section>
        {/each}
      </div>
      <section>
        <h2><Symbol name="cell_tower" />Receiver samples</h2>
        <p>
          Last hour in range. Recorded every 10 seconds. Network feeds omit
          receiver signal and noise levels.
        </p>
        <div class="tableScroll">
          <table>
            <thead>
              <tr>
                <th>Time</th><th>Messages/s</th><th>Signal dBFS</th><th>
                  Noise dBFS
                </th>
              </tr>
            </thead><tbody>
              {#each samples as t}<tr>
                  <td>{clock(t.ts)}</td><td>
                    {t.messages?.toFixed(1) ?? "N/A"}
                  </td><td>{t.signal ?? "N/A"}</td><td>{t.noise ?? "N/A"}</td>
                </tr>{/each}
            </tbody>
          </table>
        </div>
      </section>
    {:else}<md-linear-progress indeterminate aria-label="Loading statistics"
      ></md-linear-progress>{/if}
  </div>
</main>
