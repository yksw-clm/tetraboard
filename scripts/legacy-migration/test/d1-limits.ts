// 本物の D1 が文を断る制限を、送る前に静かに確かめる（https://developers.cloudflare.com/d1/platform/limits/）。
// 手元の SQLite はこの制限が緩いので、偽の D1 を通るだけでは本物で通るとは限らない。
export const d1Limits = {
  statementBytes: 100_000,
  boundParameters: 100,
  patternBytes: 50,
  functionArguments: 127,
  compoundTerms: 5,
} as const;

function stripStrings(sql: string): string {
  return sql.replace(/'(?:[^']|'')*'/gu, "''");
}

// 関数の呼び出しごとに、いちばん外側の引数の数を返す。文字列の中は見ない。
function functionArguments(sql: string): { name: string; count: number }[] {
  const text = stripStrings(sql);
  const calls: { name: string; count: number }[] = [];
  for (const match of text.matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*\(/gu)) {
    let depth = 0;
    let commas = 0;
    let empty = true;
    for (let index = match.index + match[0].length; index < text.length; index++) {
      const character = text[index]!;
      if (character === "(") depth++;
      else if (character === ")") {
        if (depth === 0) break;
        depth--;
      } else if (character === "," && depth === 0) commas++;
      else if (!/\s/u.test(character)) empty = false;
    }
    calls.push({ name: match[1]!, count: empty && commas === 0 ? 0 : commas + 1 });
  }
  return calls;
}

export function d1LimitViolations(sql: string, params: readonly unknown[] = []): string[] {
  const problems: string[] = [];
  if (new TextEncoder().encode(sql).length > d1Limits.statementBytes) problems.push("文の長さ");
  if (params.length > d1Limits.boundParameters) problems.push("引数の数");
  // LIKE と GLOB の右辺は、文に書いた文字列に限る（あとで長さを確かめられるように）。
  for (const match of sql.matchAll(/\b(?:NOT\s+)?(LIKE|GLOB)\s+(\S)/giu)) {
    if (match[2] !== "'") problems.push(`${match[1]} の型が文字列でない`);
  }
  for (const match of sql.matchAll(/\b(?:LIKE|GLOB)\s+'((?:[^']|'')*)'/giu)) {
    const pattern = match[1]!.replaceAll("''", "'");
    if (new TextEncoder().encode(pattern).length > d1Limits.patternBytes)
      problems.push(`型の長さ（${pattern.length} 字）`);
  }
  for (const { name, count } of functionArguments(sql))
    if (count > d1Limits.functionArguments) problems.push(`${name} の引数の数`);
  const compounds = stripStrings(sql).match(/\b(?:UNION|INTERSECT|EXCEPT)\b/giu)?.length ?? 0;
  if (compounds + 1 > d1Limits.compoundTerms) problems.push("複合 SELECT の項の数");
  return problems;
}
