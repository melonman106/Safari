// Discord domains share the Workers VPC route and the Wisp route so both
// transports cover the same hosts (login, API, CDN, and WebSocket gateway).
export const DISCORD_HOSTS = [
  "discord.com",
  "discord.gg",
  "discordapp.com",
  "discordapp.net",
  "discord.media",
  "discordcdn.com",
  "discord.co",
  "dis.gd",
  "discordactivities.com",
  "discordsays.com",
  "discordpartygames.com",
  "discord-activities.com",
];

export function isDiscordHost(hostname) {
  const name = String(hostname || "")
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "");
  if (!name) return false;
  return DISCORD_HOSTS.some((suffix) => name === suffix || name.endsWith(`.${suffix}`));
}
