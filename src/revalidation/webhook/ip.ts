/** Parse comma-separated IPv4 addresses. Any invalid entry disables webhook access. */
export function parseWebhookAllowedIps(value: string | undefined): string[] {
  if (!value?.trim()) return [];

  const ips = value.split(",").map((ip) => ip.trim());
  return ips.every(isIpv4Address) ? [...new Set(ips)] : [];
}

function isIpv4Address(ip: string): boolean {
  const octets = ip.split(".");
  return octets.length === 4 && octets.every(isIpv4Octet);
}

function isIpv4Octet(octet: string): boolean {
  return /^(0|[1-9]\d{0,2})$/.test(octet) && Number(octet) <= 255;
}
