export const PRODUCTS = {
  all: { label: 'All forecasts' },
  automated: {
    label: 'Traditional',
    detail: 'Combines weather-model guidance into one lightning outlook for the full forecast period.'
  },
  ai: {
    label: 'AI HOCO',
    detail: 'Uses learned weights and calibration based on past lightning observations for the full forecast period.'
  },
  outlook: {
    label: 'Manual',
    detail: 'The forecaster\'s own outlook for England and Scotland, issued by hand on thunderstorm days.'
  },
  timing: {
    label: 'Hourcast',
    detail: 'Uses time-specific model guidance to forecast lightning in individual windows. Germany, Poland, the Baltics and France use the Traditional outlook as their basis.'
  },
  nowcast: {
    label: 'Nowcast (beta)',
    detail: 'The next 3 hours, updated every 5 minutes. Starts from Hourcast and corrects it with live radar and lightning, following each storm as it moves, grows or fades. Severe flags are experimental and are not official warnings.'
  }
};

export function productButtons(attribute, value, options = ['automated', 'ai', 'timing']) {
  return options.map(key => `<button class="chipbtn" data-${attribute}="${key}" aria-pressed="${key === value}">${PRODUCTS[key].label}</button>`).join('');
}

export const hasHourcast = run => run?.stormHour === true;
export const traditionalOnlyRegion = region => ['Germany', 'Poland', 'Baltics', 'France'].includes(region);
export const hourcastRegion = region => region === 'England' || region === 'Scotland' || traditionalOnlyRegion(region);
export const nowcastRegion = region => ['England', 'Scotland', 'Germany', 'Poland', 'Baltics', 'France'].includes(region);
