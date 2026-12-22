import type { LookupAddress } from "node:dns";
import { lookup } from "node:dns";
import type { LookupFunction } from "node:net";
import { BlockList, isIP } from "node:net";
import type { RequestInit, Response } from "undici";
import { Agent, buildConnector, fetch } from "undici";

const createBlockList = (
  family: "ipv4" | "ipv6",
  subnets: [network: string, prefix: number][]
): BlockList => {
  const list = new BlockList();
  for (const [network, prefix] of subnets) {
    list.addSubnet(network, prefix, family);
  }
  return list;
};

// Separate lists: BlockList also matches IPv4 addresses against IPv6 rules (as
// ::ffff:a.b.c.d), so in a shared list "::/3" would block all of IPv4.
const blockedIpv4 = createBlockList("ipv4", [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  // Multicast and reserved, including broadcast.
  ["224.0.0.0", 3],
]);
const blockedIpv6 = createBlockList("ipv6", [
  // Public IPv6 is 2000::/3, so these three block everything outside it:
  // loopback, link-local, private and IPv4-mapped addresses.
  ["::", 3],
  ["4000::", 2],
  ["8000::", 1],
  // Documentation range.
  ["2001:db8::", 32],
  // Teredo and 6to4 embed an IPv4 address, which could be a private one.
  ["2001::", 32],
  ["2002::", 16],
]);

export class PrivateAddressError extends Error {}

const isPublicAddress = (address: string): boolean => {
  const version = isIP(address);
  if (version === 4) {
    return !blockedIpv4.check(address, "ipv4");
  }
  return version === 6 && !blockedIpv6.check(address, "ipv6");
};

const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(
    hostname,
    { ...options, all: true },
    (error, addresses: LookupAddress[]) => {
      if (error) {
        callback(error, "");
        return;
      }
      // Only connect to the public ones. With DNS64, a public IPv4 site also
      // gets an address in a blocked IPv6 range.
      const allowed = addresses.filter((a) => isPublicAddress(a.address));
      const [first] = allowed;
      if (!first) {
        callback(
          new PrivateAddressError(`${hostname} is not a public host`),
          ""
        );
        return;
      }
      if (options.all) {
        callback(null, allowed);
        return;
      }
      callback(null, first.address, first.family);
    }
  );
};

const connect = buildConnector({ lookup: publicLookup });

const publicOnlyAgent = new Agent({
  connect: (options, callback) => {
    // Node skips the lookup for literal IPs, so check those here.
    const { hostname } = options;
    if (isIP(hostname) !== 0 && !isPublicAddress(hostname)) {
      callback(
        new PrivateAddressError(`${hostname} is not a public host`),
        null
      );
      return;
    }
    connect(options, callback);
  },
});

/**
 * Like fetch, but throws PrivateAddressError for hosts that aren't public. The
 * check runs on the resolved IP of every connection, so redirects and DNS names
 * pointing at private hosts are covered.
 */
export const fetchPublic = async (
  url: URL,
  init: Omit<RequestInit, "dispatcher">
): Promise<Response> => {
  try {
    return await fetch(url, { ...init, dispatcher: publicOnlyAgent });
  } catch (error) {
    if (error instanceof Error && error.cause instanceof PrivateAddressError) {
      throw error.cause;
    }
    throw error;
  }
};
