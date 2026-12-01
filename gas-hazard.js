/**
 * Gas hazard presentation — pure ES module port of the desktop Java classes
 * com.smartfactory.ui.GasHazard and com.smartfactory.ui.GasBoxAppearance
 * (work/window-fit-20261102/desktop-java/src/main/java/com/smartfactory/ui/).
 *
 * Pure presentation assessment of caller-supplied *simulated* combustible-gas %LEL
 * readings. It never writes alarms, never controls equipment and never infers a real
 * concentration: usable data is only the supplied value, thresholds, provenance and
 * time. Unusable data stays UNKNOWN instead of becoming zero or a default level.
 *
 * The module is pure logic: no DOM, no network, no third-party imports, no locale or
 * wall-clock reads. All text is Chinese and all numbers use `formatGasDecimal`, which
 * mirrors Java `BigDecimal.valueOf(value).stripTrailingZeros().toPlainString()` so a
 * below-threshold value such as 24.999 is never rounded up to the 25 %LEL boundary.
 */

/** Reading older than this is unusable (Java MAX_AGE = 4 s). */
const MAX_AGE_MS = 4000;
/** Reading from further in the future is unusable (Java MIN_AGE = -2 s). */
const MIN_AGE_MS = -2000;
/** Disclaimer appended to every assessment detail. */
const LIMITS = '可燃性演示，非毒性／缺氧评估；低于阈值不代表安全';
/** Maximum displayed source label length in code points (Java clips at 64). */
const SOURCE_LIMIT = 64;
/**
 * Characters removed from a displayed source: ISO controls, format/bidi characters,
 * unpaired surrogates, all Unicode separators and whitespace, and markup delimiters.
 * (Java: isISOControl || FORMAT || SURROGATE || isWhitespace || isSpaceChar || '<' || '>').
 */
const SOURCE_FILTER = /[\p{Cc}\p{Cf}\p{Cs}\p{Z}\s<>]/u;

const LEVEL_UNKNOWN = 'UNKNOWN';
const LEVEL_BELOW = 'BELOW';
const LEVEL_FIRST = 'FIRST';
const LEVEL_SECOND = 'SECOND';

const UNKNOWN_COLOR = '#94a3b8';
const BELOW_COLOR = '#86efac';
const FIRST_COLOR = '#fbbf24';
const SECOND_COLOR = '#ef4444';

const UNKNOWN_TITLE = '未评估（模拟）';
const BELOW_TITLE = '低于一级阈值（模拟）';
const FIRST_TITLE = '一级报警（模拟）';
const SECOND_TITLE = '二级报警（模拟）';

/** GasBoxAppearance styles (Java constants UNKNOWN / RESEARCH, plus level styles). */
const UNKNOWN_BOX_STYLE = Object.freeze({
  color: UNKNOWN_COLOR,
  title: '气体区域·危害未评估（模拟）',
  detail: '无有效场景读数，无法判断危险程度',
  alarming: false,
  uncertain: true,
});
const RESEARCH_BOX_STYLE = Object.freeze({
  color: UNKNOWN_COLOR,
  title: '气体羽流候选·危害未评估（研究）',
  detail: '无浓度读数，无法判断危险程度',
  alarming: false,
  uncertain: true,
});

/**
 * Formats a finite number exactly like Java
 * `BigDecimal.valueOf(value).stripTrailingZeros().toPlainString()`: no locale, no
 * grouping, no binary floating-point noise, no trailing fractional zeros. JavaScript's
 * shortest round-trip `String(value)` already matches the Java digits for finite
 * numbers; scientific notation (m < 1e-6 or m >= 1e21) is expanded to plain decimal.
 *
 * @param {number} value
 * @returns {string} e.g. `0.9`, `24.999`, `30`, `0.0000001`
 */
export function formatGasDecimal(value) {
  if (!Number.isFinite(value)) return String(value);
  const text = String(value);
  if (!/e/i.test(text)) return text;
  const match = /^(-?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(text);
  if (match === null) return text;
  const sign = match[1];
  const integer = match[2];
  const fraction = match[3] ?? '';
  const digits = integer + fraction;
  const point = integer.length + Number(match[4]);
  let plain;
  if (point <= 0) plain = '0.' + '0'.repeat(-point) + digits;
  else if (point >= digits.length) plain = digits + '0'.repeat(point - digits.length);
  else plain = digits.slice(0, point) + '.' + digits.slice(point);
  return sign + plain;
}

/**
 * Bounded plain label for an untrusted source string. Mirrors Java
 * GasHazard.displaySource: every filtered character acts as a single word separator
 * (collapsed with neighbours), the label is clipped to 64 code points and a clipped
 * label ends with an ellipsis. Unicode pairs are never split. The original provenance
 * on the reading object is never modified.
 *
 * @param {unknown} source
 * @returns {string}
 */
function displaySource(source) {
  if (source === null || source === undefined) return '';
  const text = String(source);
  let label = '';
  let length = 0;
  let space = false;
  let clipped = false;
  for (const codePoint of text) {
    if (SOURCE_FILTER.test(codePoint)) {
      space = label.length > 0;
      continue;
    }
    if (space) {
      if (length === SOURCE_LIMIT) {
        clipped = true;
        break;
      }
      label += ' ';
      length += 1;
      space = false;
    }
    if (length === SOURCE_LIMIT) {
      clipped = true;
      break;
    }
    label += codePoint;
    length += 1;
  }
  // Java stripTrailing(): only the separator space appended above can trail the label.
  return label.replace(/ +$/, '') + (clipped ? '…' : '');
}

function unknownAssessment(reading, source, reason) {
  const detail = '来源：“' + (source === '' ? '未提供' : source) + '”；' + reason
    + '；无有效模拟浓度，未作阈值评估；' + LIMITS;
  return {
    level: LEVEL_UNKNOWN,
    title: UNKNOWN_TITLE,
    color: UNKNOWN_COLOR,
    detail,
    reading,
  };
}

/**
 * Evaluates a caller-supplied simulated combustible-gas reading.
 *
 * @param {{value:number,unit:string,first:number,second:number,
 *   observedAt:(number|null),source:(string|null),simulated:boolean}|null} reading
 *   `observedAt` is an epoch-milliseconds timestamp (contract: JS number, `null` when
 *   absent). The original object is returned unchanged as `reading` for provenance.
 * @param {number} nowMs evaluation time as epoch milliseconds; non-finite values are
 *   treated as a missing evaluation time.
 * @returns {{level:'UNKNOWN'|'BELOW'|'FIRST'|'SECOND',title:string,color:string,
 *   detail:string,reading:object|null}}
 *   UNKNOWN / BELOW / FIRST / SECOND with titles 未评估（模拟） / 低于一级阈值（模拟） /
 *   一级报警（模拟） / 二级报警（模拟） and colors #94a3b8 / #86efac / #fbbf24 / #ef4444.
 */
export function evaluateGasHazard(reading, nowMs) {
  const source = displaySource(reading === null || reading === undefined ? null : reading.source);
  if (reading === null || reading === undefined) {
    return unknownAssessment(null, source, '缺少模拟读数');
  }
  if (!Number.isFinite(nowMs)) return unknownAssessment(reading, source, '缺少评估时间');
  if (!reading.simulated) return unknownAssessment(reading, source, '读数未标记为软件模拟');
  if (reading.unit !== '%LEL') return unknownAssessment(reading, source, '单位必须为 %LEL');
  if (!Number.isFinite(reading.value) || reading.value < 0 || reading.value > 100) {
    return unknownAssessment(reading, source, '模拟浓度无效');
  }
  if (!Number.isFinite(reading.first) || !Number.isFinite(reading.second)
    || reading.first <= 0 || reading.first >= reading.second || reading.second > 100) {
    return unknownAssessment(reading, source, '模拟报警阈值无效');
  }
  if (source === '') return unknownAssessment(reading, source, '缺少可显示的模拟来源');
  if (!Number.isFinite(reading.observedAt)) {
    return unknownAssessment(reading, source, '缺少读数时间');
  }
  const age = nowMs - reading.observedAt;
  if (age < MIN_AGE_MS) return unknownAssessment(reading, source, '读数时间超出未来容差');
  if (age > MAX_AGE_MS) return unknownAssessment(reading, source, '模拟读数已过期');

  const detail = '来源：“' + source + '”；模拟浓度 ' + formatGasDecimal(reading.value) + ' %LEL'
    + '；一级阈值 ' + formatGasDecimal(reading.first) + ' %LEL'
    + '；二级阈值 ' + formatGasDecimal(reading.second) + ' %LEL；' + LIMITS;
  if (reading.value >= reading.second) {
    return {
      level: LEVEL_SECOND, title: SECOND_TITLE, color: SECOND_COLOR, detail, reading,
    };
  }
  if (reading.value >= reading.first) {
    return {
      level: LEVEL_FIRST, title: FIRST_TITLE, color: FIRST_COLOR, detail, reading,
    };
  }
  return {
    level: LEVEL_BELOW, title: BELOW_TITLE, color: BELOW_COLOR, detail, reading,
  };
}

function simulatedBoxStyle(hazard, title, alarming) {
  return {
    color: hazard.color,
    title,
    detail: formatGasDecimal(hazard.reading.value) + ' %LEL · 场景值，非框内实测',
    alarming,
    uncertain: false,
  };
}

/**
 * Presentation style for a gas box plus its hazard assessment. Port of Java
 * GasBoxAppearance.of.
 *
 * - `GAS_PLUME` (research candidate) is always gray/uncertain; it never borrows a
 *   simulated danger level from a scene reading.
 * - `GAS_PLUME_SIMULATED` follows the caller's assessment: BELOW/FIRST/SECOND map to
 *   the hazard color and title, UNKNOWN maps to the gray unevaluated style.
 * - The detail shows the caller's scenario value (not a box measurement), formatted
 *   without rounding so 24.999 can never display as 25.
 *
 * @param {{label:string}|null} box box-like object (`GAS_PLUME` or `GAS_PLUME_SIMULATED`)
 * @param {object|null} hazard result of {@link evaluateGasHazard}
 * @returns {{color:string,title:string,detail:string,alarming:boolean,uncertain:boolean}}
 * @throws {TypeError} on a missing box or an unsupported (non-gas) label
 */
export function gasBoxStyle(box, hazard) {
  if (box === null || box === undefined) throw new TypeError('Missing gas box');
  if (box.label === 'GAS_PLUME') return { ...RESEARCH_BOX_STYLE };
  if (box.label !== 'GAS_PLUME_SIMULATED') throw new TypeError('Unsupported gas box label');
  if (hazard === null || hazard === undefined || hazard.level === null || hazard.level === undefined
    || hazard.reading === null || hazard.reading === undefined) {
    return { ...UNKNOWN_BOX_STYLE };
  }
  switch (hazard.level) {
    case LEVEL_BELOW:
      return simulatedBoxStyle(hazard, '可燃气体·低于报警阈值（模拟）', false);
    case LEVEL_FIRST:
      return simulatedBoxStyle(hazard, '可燃气体·一级报警（模拟）', true);
    case LEVEL_SECOND:
      return simulatedBoxStyle(hazard, '可燃气体·二级报警（模拟）', true);
    default:
      return { ...UNKNOWN_BOX_STYLE };
  }
}
