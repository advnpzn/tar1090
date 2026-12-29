<script module lang="ts">
  import add from "@material-symbols/svg-400/rounded/add.svg?raw";
  import arrow_back from "@material-symbols/svg-400/rounded/arrow_back.svg?raw";
  import arrow_forward from "@material-symbols/svg-400/rounded/arrow_forward.svg?raw";
  import bar_chart from "@material-symbols/svg-400/rounded/bar_chart.svg?raw";
  import cell_tower from "@material-symbols/svg-400/rounded/cell_tower.svg?raw";
  import center_focus_strong from "@material-symbols/svg-400/rounded/center_focus_strong.svg?raw";
  import check from "@material-symbols/svg-400/rounded/check.svg?raw";
  import chevron_left from "@material-symbols/svg-400/rounded/chevron_left.svg?raw";
  import chevron_right from "@material-symbols/svg-400/rounded/chevron_right.svg?raw";
  import close from "@material-symbols/svg-400/rounded/close.svg?raw";
  import dark_mode from "@material-symbols/svg-400/rounded/dark_mode.svg?raw";
  import explore from "@material-symbols/svg-400/rounded/explore.svg?raw";
  import expand_circle_down from "@material-symbols/svg-400/rounded/expand_circle_down.svg?raw";
  import flight from "@material-symbols/svg-400/rounded/flight.svg?raw";
  import flight_takeoff from "@material-symbols/svg-400/rounded/flight_takeoff.svg?raw";
  import fullscreen from "@material-symbols/svg-400/rounded/fullscreen.svg?raw";
  import history from "@material-symbols/svg-400/rounded/history.svg?raw";
  import layers from "@material-symbols/svg-400/rounded/layers.svg?raw";
  import left_panel_open from "@material-symbols/svg-400/rounded/left_panel_open.svg?raw";
  import light_mode from "@material-symbols/svg-400/rounded/light_mode.svg?raw";
  import location_off from "@material-symbols/svg-400/rounded/location_off.svg?raw";
  import my_location from "@material-symbols/svg-400/rounded/my_location.svg?raw";
  import pause from "@material-symbols/svg-400/rounded/pause.svg?raw";
  import play_arrow from "@material-symbols/svg-400/rounded/play_arrow.svg?raw";
  import radar from "@material-symbols/svg-400/rounded/radar.svg?raw";
  import remove from "@material-symbols/svg-400/rounded/remove.svg?raw";
  import search from "@material-symbols/svg-400/rounded/search.svg?raw";
  import settings from "@material-symbols/svg-400/rounded/settings.svg?raw";
  import share from "@material-symbols/svg-400/rounded/share.svg?raw";
  import star from "@material-symbols/svg-400/rounded/star.svg?raw";
  import table_rows from "@material-symbols/svg-400/rounded/table_rows.svg?raw";
  import tune from "@material-symbols/svg-400/rounded/tune.svg?raw";
  import flight_fill from "@material-symbols/svg-400/rounded/flight-fill.svg?raw";
  import radar_fill from "@material-symbols/svg-400/rounded/radar-fill.svg?raw";
  import history_fill from "@material-symbols/svg-400/rounded/history-fill.svg?raw";
  import bar_chart_fill from "@material-symbols/svg-400/rounded/bar_chart-fill.svg?raw";
  import star_fill from "@material-symbols/svg-400/rounded/star-fill.svg?raw";
  import layers_fill from "@material-symbols/svg-400/rounded/layers-fill.svg?raw";
  import tune_fill from "@material-symbols/svg-400/rounded/tune-fill.svg?raw";
  import play_arrow_fill from "@material-symbols/svg-400/rounded/play_arrow-fill.svg?raw";
  import pause_fill from "@material-symbols/svg-400/rounded/pause-fill.svg?raw";

  const icons = {
    add,
    arrow_back,
    arrow_forward,
    bar_chart,
    cell_tower,
    center_focus_strong,
    check,
    chevron_left,
    chevron_right,
    close,
    dark_mode,
    explore,
    expand_circle_down,
    flight,
    flight_takeoff,
    fullscreen,
    history,
    layers,
    left_panel_open,
    light_mode,
    location_off,
    my_location,
    pause,
    play_arrow,
    radar,
    remove,
    search,
    settings,
    share,
    star,
    table_rows,
    tune,
  };
  const solid: Partial<Record<keyof typeof icons, string>> = {
    flight: flight_fill,
    radar: radar_fill,
    history: history_fill,
    bar_chart: bar_chart_fill,
    star: star_fill,
    layers: layers_fill,
    tune: tune_fill,
    play_arrow: play_arrow_fill,
    pause: pause_fill,
  };
</script>

<script lang="ts">
  let {
    name,
    filled = false,
    size = 24,
    style = "",
  }: {
    name: keyof typeof icons;
    filled?: boolean;
    size?: number;
    style?: string;
  } = $props();
</script>

<!-- Only build-time Material Symbols SVG imports enter this markup. -->
<span
  class="symbol"
  aria-hidden="true"
  style:width={size + "px"}
  style:height={size + "px"}
  {style}
>
  {@html filled ? (solid[name] ?? icons[name]) : icons[name]}
</span>
