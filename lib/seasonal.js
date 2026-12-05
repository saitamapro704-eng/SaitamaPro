const TIME_ZONE = 'America/Lima';

function limaDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date);
  const get = (type) => Number(parts.find((part) => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day') };
}

export function isHolidayMode(date = new Date()) {
  const { month, day } = limaDateParts(date);
  return (month === 12 && day >= 11) || (month === 1 && day <= 10);
}

export function holidayKind(date = new Date()) {
  if (!isHolidayMode(date)) return null;
  const { month, day } = limaDateParts(date);
  if (month === 12 && day === 24) return 'nochebuena';
  if (month === 12 && day === 25) return 'navidad';
  if (month === 12 && day === 31) return 'fin-de-ano';
  if (month === 1 && day === 1) return 'ano-nuevo';
  return 'navidad';
}

export function seasonalFrame(date = new Date()) {
  if (!isHolidayMode(date)) return '༺═───── ✦ ─────═༻';
  const kind = holidayKind(date);
  const label = kind === 'nochebuena' ? 'NOCHEBUENA' : kind === 'fin-de-ano' ? 'AÑO NUEVO 2027' : kind === 'ano-nuevo' ? 'FELIZ AÑO NUEVO' : 'MODO NAVIDAD';
  return `🎄༺═ ${label} • SAITAMABOT PRO ═༻🎅`;
}
