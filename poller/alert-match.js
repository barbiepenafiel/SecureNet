/**
 * Which alerts belong to a device.
 *
 * By its hardware address when it is known: addresses (IP) are handed from
 * one device to another, so two records can share one. Matching by IP made
 * such records cancel each other — one "back online", the other "offline" —
 * on every scan. Devices without a known MAC are still matched by IP.
 */

// ilike pattern for alerts.meta ("IP: … · MAC: … · Location: …")
function metaPattern(dev, ip = dev.ip) {
  return dev.mac ? `%MAC: ${dev.mac} %` : `%IP: ${ip} %`
}

// Cache key for what was last announced about a device
function announceKey(dev, ip = dev.ip) {
  return dev.mac ? `mac:${dev.mac.toUpperCase()}` : `ip:${ip}`
}

module.exports = { metaPattern, announceKey }
