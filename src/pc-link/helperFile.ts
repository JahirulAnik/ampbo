// The helper for "Link my PC" as one file to download: a .cmd that Windows opens with a double click.
// Its first lines start PowerShell with the rest of the file (see helper.ps1).

const START = String.raw`<# : Diodebench PC Link. Open this file once: then "Link my PC" in Diodebench works with a click.
@echo off
title Diodebench PC Link
set "DIODEBENCH_SETUP=%~f0"
"%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -STA -WindowStyle Hidden -Command "& ([ScriptBlock]::Create([IO.File]::ReadAllText($env:DIODEBENCH_SETUP)))"
exit /b
#>
`;

export const HELPER_NAME = 'Diodebench PC Link.cmd';

/** The file for one web address: the helper answers only pages from there. */
export function helperFile(script: string, site: string): string {
  if (!/^https?:\/\/[A-Za-z0-9.\-[\]:]+$/.test(site)) throw new Error(`The PC link does not work from this address: ${site}`);
  // Windows reads .cmd files with its own line ends only
  return (START + script.replace('__DIODEBENCH_SITE__', site)).replace(/\r?\n/g, '\r\n');
}

/** Downloads the helper. */
export async function downloadHelper() {
  const { default: script } = await import('./helper.ps1?raw');
  const url = URL.createObjectURL(new Blob([helperFile(script, location.origin)], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = HELPER_NAME;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
