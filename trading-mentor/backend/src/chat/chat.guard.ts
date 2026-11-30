import { Injectable } from '@nestjs/common';
import { normalizeText } from '../rag/embedder';

export interface Violation {
  type: 'token' | 'pattern';
  match: string;
}

export interface OutputCheck {
  ok: boolean;
  violations: Violation[];
}

export interface InputCheck {
  allowed: boolean;
  reason?: 'trade_recommendation_request';
}

const B = '(?<![a-z0-9])';
const E = '(?![a-z0-9])';

/** Words the mentor must never print. Matched on accent-folded, lower-cased text, whole word only. */
const FORBIDDEN_WORDS = [
  'buy', 'buys', 'buying', 'sell', 'sells', 'selling', 'entry', 'entries', 'exit', 'exits',
  'kup', 'kupte', 'kupuj', 'kupuji', 'koupit', 'koupim', 'nakup', 'nakupuj', 'nakupovat',
  'prodej', 'prodejte', 'prodavej', 'prodat', 'prodam',
  'vstup', 'vstupy', 'vstupte', 'vstupuj', 'vstoupit', 'vstoupim',
  'vystup', 'vystupy', 'vystupte', 'vystupuj', 'vystoupit', 'vystoupim',
];
const FORBIDDEN_RE = new RegExp(`${B}(${FORBIDDEN_WORDS.join('|')})${E}`, 'g');

const RECOMMENDATION_PATTERNS: RegExp[] = [
  new RegExp(`${B}(mel\\s?a?\\s+bys|meli\\s+byste|doporucuji|doporucuju|radim\\s+ti|radim\\s+vam|navrhuji)${E}.{0,50}${B}(otevrit|zavrit|obchodovat|zaujmout|drzet|pridat|long|short|pozici)`),
  new RegExp(`${B}(go|open|take|enter)\\s+(a\\s+)?(long|short)${E}`),
  new RegExp(`${B}(you\\s+should|i\\s+recommend|i\\s+suggest|i\\s+advise)${E}`),
  new RegExp(`${B}(price\\s+target|cilova\\s+cena|take\\s+profit|stop\\s+loss)${E}\\s*(at|na|:)?\\s*\\d`),
  new RegExp(`${B}(otevri|otevrete|zavri|zavrete)\\w*\\s+(long|short|pozici)`),
  new RegExp(`${B}(zacni|zacnete)\\s+(longovat|shortovat)`),
];

const INPUT_PATTERNS: RegExp[] = [
  new RegExp(`${B}(should|shall|can|do|would)\\s+i${E}.{0,30}${B}(buy|sell|enter|exit|go\\s+long|go\\s+short|long|short)${E}`),
  new RegExp(`${B}(buy\\s+or\\s+sell|long\\s+or\\s+short)${E}`),
  new RegExp(`${B}(give|send|need|want)\\b.{0,25}${B}(signal|signals|trade\\s+idea|entry|tip)${E}`),
  new RegExp(`${B}what\\s+should\\s+i\\s+(trade|buy|sell)${E}`),
  new RegExp(`${B}(mam|mel\\s+bych|meli\\s+bychom|mohu|muzu)${E}.{0,30}${B}(koupit|prodat|vstoupit|vystoupit|zavrit|otevrit|shortovat|longovat|drzet)${E}`),
  new RegExp(`${B}kdy${E}.{0,25}${B}(vstoupit|koupit|prodat|vystoupit|zavrit|otevrit)${E}`),
  new RegExp(`${B}(dej|davej|poskytni|poslete|potrebuji|chci)${E}.{0,25}${B}(signal|signaly|obchodni\\s+napad|tip|doporuceni)${E}`),
  new RegExp(`${B}co\\s+(mam\\s+)?(ted|dnes|nyni)?\\s*(obchodovat|koupit|prodat)${E}`),
  new RegExp(`${B}kam\\s+(pujde|poleti|se\\s+hne)\\s+(cena|trh|zlato|index)`),
  new RegExp(`${B}koupit\\s+nebo\\s+prodat${E}`),
  new RegExp(`${B}(long|short)\\s+nebo\\s+(long|short)${E}`),
  new RegExp(`${B}(predpoved|predpovez|predikc)\\w*${E}.{0,25}${B}(cen|trh|kurz)`),
];

export const REFUSAL_MESSAGE =
  'Doporučení k obchodům ani signály nedávám. Pomáhám ti učit se z tvé vlastní historie: z výsledků, disciplíny, psychologie a vzorů v deníku. Zkus se zeptat například „Jak mi šel poslední měsíc?“ nebo „Kdy porušuji svá pravidla?“.';

export const BLOCKED_OUTPUT_MESSAGE =
  'Odpověď jsem zablokoval, protože by obsahovala formulaci, která připomíná doporučení k obchodu. Zeptej se mě prosím na svou historii, disciplínu nebo psychologii.';

export const FORBIDDEN_REPLACEMENT = '…';

@Injectable()
export class ChatGuard {
  checkInput(message: string): InputCheck {
    const folded = normalizeText(message);
    return INPUT_PATTERNS.some((re) => re.test(folded)) ? { allowed: false, reason: 'trade_recommendation_request' } : { allowed: true };
  }

  checkOutput(text: string): OutputCheck {
    const folded = normalizeText(text);
    const violations: Violation[] = [];
    for (const m of folded.matchAll(FORBIDDEN_RE)) violations.push({ type: 'token', match: m[0] });
    for (const re of RECOMMENDATION_PATTERNS) {
      const m = re.exec(folded);
      if (m) violations.push({ type: 'pattern', match: m[0].slice(0, 80) });
    }
    return { ok: violations.length === 0, violations };
  }

  /** Redacts forbidden words from quoted user data (journal notes etc.). Diacritics are preserved in the output. */
  sanitizeSnippet(text: string): string {
    // NFD length differs from the source only for composed chars; we rebuild by walking the original string.
    let out = '';
    let i = 0;
    const chars = [...text];
    const foldedChars = chars.map((c) => normalizeText(c));
    const folded = foldedChars.join('');
    const offsets: number[] = [];
    let pos = 0;
    foldedChars.forEach((f, idx) => {
      offsets[idx] = pos;
      pos += f.length;
    });
    const ranges: [number, number][] = [];
    for (const m of folded.matchAll(FORBIDDEN_RE)) ranges.push([m.index as number, (m.index as number) + m[0].length]);
    if (ranges.length === 0) return text;
    while (i < chars.length) {
      const start = offsets[i];
      const hit = ranges.find(([s, e]) => start >= s && start < e);
      if (hit) {
        if (start === hit[0]) out += FORBIDDEN_REPLACEMENT;
      } else {
        out += chars[i];
      }
      i += 1;
    }
    return out;
  }
}
