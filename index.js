const { Client, GatewayIntentBits, EmbedBuilder, AttachmentBuilder, PermissionFlagsBits, ActivityType, ChannelType } = require('discord.js');
const mongoose = require('mongoose');
const { createCanvas, loadImage } = require('canvas');
const express = require("express");
const crypto = require("crypto");
const path = require('path');

require('dotenv').config();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildInvites,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.DirectMessages,
        GatewayIntentBits.GuildMessageReactions,
        GatewayIntentBits.GuildVoiceStates
    ]
});

const DISCORD_TOKEN = process.env.DISCORD_TOKEN;
const MONGODB_URI = process.env.MONGODB_URI;
const TOPGG_WEBHOOK_SECRET = process.env.TOPGG_WEBHOOK_SECRET;

const ALLOWED_TOURNEY_GUILDS = new Set([
    "780446654062264342",
    "498898363350253569",
    "1262760081041395793"
])
const ALLOWED_OTHERS_GUILDS = new Set([
    "780446654062264342",
    "498898363350253569"
])
const BANNED_WORDS = ['nigga', 'nibba', 'gga', 'nigger', 'wigger', 'ass', 'fuck'];
const KEYBOARD_CHARS_REGEX = /[A-Za-z0-9 *&|.,_#$%=+:;-]/;
const TARGET_GUILD_ID = '498898363350253569';
const WELCOME_CHANNEL_ID = '498898363350253571';
const VERIFY_CHANNEL_ID = '623176341830762526';
const LEVEL_ROLES = [
    { level: 1, roleId: '498915544876056577' },
    { level: 7, roleId: '836422040591925248' },
    { level: 15, roleId: '836421588684898342' },
    { level: 25, roleId: '500011042357772288' },
    { level: 38, roleId: '500011531430395905' },
    { level: 51, roleId: '500011920540303362' },
    { level: 62, roleId: '500012144243507201' },
    { level: 75, roleId: '500012320089440286' },
    { level: 88, roleId: '500012762228064285' },
    { level: 100, roleId: '499120445501603840' },
];
const EXCLUDED_VC_CHANNELS = new Set([
    "849004709490589726",
    "852966290981126174",
    "849005281803632723"
]);
const TICK_INTERVAL = 60 * 1000;
const MIN_ELIGIBLE_USERS = 2;
const activeVCUsers = new Map();
const guildInvites = new Map();
const guildVanityUses = new Map();
const INVITE_TRACK_GUILD_ID = '498898363350253569';
const INVITE_LOG_CHANNEL_ID = '522005174076833792';
const PREFIX = "!";
const EMBED_COLOR = 0x9b5cff;
const TOURNAMENT_ORGANISER_ROLE_ID = "1576872264211890177";
const TOURNAMENT_PLAYER_ROLE_ID = "1576871851634856058";
const PROFILE_SCREENSHOT_CHANNEL_ID = "1576619546624794767";
const EMBED_DESCRIPTION_LIMIT = 3500;
const guildLocks = new Map();

let cachedBackground = null;
let xpInterval = null;

const userStatsSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    guildId: { type: String, required: true },
    xp: { type: Number, default: 0 },
    level: { type: Number, default: 0 },
    nextXP: { type: Number, default: 1000 },
    lastMessageXPAt: { type: Number, default: null }
}, { versionKey: false });

userStatsSchema.index({ userId: 1, guildId: 1 }, { unique: true });
userStatsSchema.index({ guildId: 1, level: -1, xp: -1 });

const guildSettingsSchema = new mongoose.Schema({
    guildId: { type: String, required: true, unique: true },
    xpBoostEnabled: { type: Boolean, default: false },
    ghostPingEnabled: { type: Boolean, default: false }
}, { versionKey: false });

const matchSchema = new mongoose.Schema({
    id: { type: String, required: true },
    tournamentId: { type: String, required: true },
    bracket: { type: String, enum: ["W", "L", "GF"], default: "W" },
    round: { type: Number, required: true },
    player1: { type: String, default: null },
    player2: { type: String, default: null },
    winner: { type: String, default: null },
    status: { type: String, enum: ["pending", "completed"], default: "pending" },
    resultType: { type: String, default: null },
    createdAt: { type: Number, default: () => Date.now() },
    completedAt: { type: Number, default: null }
}, { _id: false });

const playerModeSchema = new mongoose.Schema({
    userId: { type: String, required: true },
    mode: { type: String, enum: ["manual", "td"], required: true }
}, { _id: false });

const tournamentSchema = new mongoose.Schema({
    id: { type: String, required: true },
    guildId: { type: String, required: true },
    name: { type: String, required: true },
    type: { type: String, enum: ["SE", "DE"], default: "SE" },
    channelId: { type: String, default: null },
    hostId: { type: String, required: true },
    maxPlayers: { type: Number, required: true },
    players: { type: [String], default: [] },
    disqualified: { type: [String], default: [] },
    playerModes: { type: [playerModeSchema], default: [] },
    matches: { type: [matchSchema], default: [] },
    currentRound: { type: Number, default: 0 },
    losersRound: { type: Number, default: 0 },
    grandFinalRound: { type: Number, default: 0 },
    winnersFinished: { type: Boolean, default: false },
    losersFinished: { type: Boolean, default: false },
    winnersChampion: { type: String, default: null },
    losersChampion: { type: String, default: null },
    winner: { type: String, default: null },
    status: {
        type: String,
        enum: ["registration", "registration_closed", "active", "completed", "cancelled"],
        default: "registration"
    },
    createdAt: { type: Number, default: () => Date.now() },
    startedAt: { type: Number, default: null },
    completedAt: { type: Number, default: null },
    cancelledAt: { type: Number, default: null }
}, { versionKey: false });

tournamentSchema.index({ guildId: 1, id: 1 }, { unique: true });
tournamentSchema.index({ guildId: 1, status: 1 });
tournamentSchema.index({ guildId: 1, "matches.id": 1 });

const counterSchema = new mongoose.Schema({
    _id: { type: String },
    seq: { type: Number, default: 0 }
}, { versionKey: false });

const tournamentBanSchema = new mongoose.Schema({
    guildId: { type: String, required: true },
    userId: { type: String, required: true },
    bannedBy: { type: String, required: true },
    bannedAt: { type: Number, default: () => Date.now() }
}, { versionKey: false });

tournamentBanSchema.index({ guildId: 1, userId: 1 }, { unique: true });

const UserStats = mongoose.model("UserStats", userStatsSchema);
const GuildSettings = mongoose.model("GuildSettings", guildSettingsSchema);
const Tournament = mongoose.model("Tournament", tournamentSchema);
const Counter = mongoose.model("Counter", counterSchema);
const TournamentBan = mongoose.model("TournamentBan", tournamentBanSchema);

async function ensureUserInitialized(userId, guildId) {
    await UserStats.updateOne(
        { userId, guildId },
        { $setOnInsert: { xp: 0, level: 0, nextXP: 1000, lastMessageXPAt: null } },
        { upsert: true }
    );
}

async function addXP(userId, guildId, amount) {
    return UserStats.findOneAndUpdate(
        { userId, guildId },
        {
            $inc: { xp: amount },
            $setOnInsert: { level: 0, nextXP: 1000, lastMessageXPAt: null }
        },
        { upsert: true, new: true }
    ).lean();
}

async function getXPBoost(guildId) {
    const settings = await GuildSettings.findOne({ guildId }).lean();
    return settings?.xpBoostEnabled ? 1 : 0;
}

async function setXPBoost(guildId, enabled) {
    await GuildSettings.updateOne({ guildId }, { $set: { xpBoostEnabled: enabled } }, { upsert: true });
}

async function getGhostPing(guildId) {
    const settings = await GuildSettings.findOne({ guildId }).lean();
    return settings?.ghostPingEnabled ? 1 : 0;
}

async function setGhostPing(guildId, enabled) {
    await GuildSettings.updateOne({ guildId }, { $set: { ghostPingEnabled: enabled } }, { upsert: true });
}

async function getLeaderboard(guildId) {
    const stats = await UserStats.find({ guildId }).sort({ level: -1, xp: -1 }).lean();
    return stats.map(s => ({ userId: s.userId, xp: s.xp, level: s.level }));
}

async function getTournament(guildId, tournamentId) {
    return Tournament.findOne({ guildId, id: tournamentId }).lean();
}

async function saveTournament(tournament) {
    const { _id, ...data } = tournament;
    await Tournament.replaceOne({ guildId: data.guildId, id: data.id }, data, { upsert: true });
}

async function nextSequence(key, amount = 1) {
    const counter = await Counter.findOneAndUpdate(
        { _id: key },
        { $inc: { seq: amount } },
        { new: true, upsert: true }
    );
    return counter.seq;
}

async function getNextTournamentId(guildId) {
    const seq = await nextSequence(`tournament:${guildId}`);
    return `T${String(seq).padStart(3, "0")}`;
}

async function getNextMatchIds(guildId, count) {
    if (count <= 0) return [];
    const last = await nextSequence(`match:${guildId}`, count);
    return Array.from({ length: count }, (_, i) => `M${String(last - count + 1 + i).padStart(4, "0")}`);
}

function shuffle(array) {
    const result = [...array];
    for (let i = result.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
}

function nextPowerOfTwo(number) {
    let power = 1;
    while (power < number) power *= 2;
    return power;
}

function getUserIdFromMention(value) {
    if (!value) return null;
    const match = value.match(/^<@!?(\d+)>$/);
    return match ? match[1] : null;
}

function parseUserId(value) {
    return getUserIdFromMention(value) || (/^\d{17,20}$/.test(value || "") ? value : null);
}

async function formatUser(guild, userId) {
    try {
        const member = await guild.members.fetch(userId);
        return `<@${userId}> (${member.user.username})`;
    } catch {
        try {
            const user = await client.users.fetch(userId);
            return `<@${userId}> (${user.username})`;
        } catch {
            return `<@${userId}>`;
        }
    }
}

async function formatUsers(guild, userIds) {
    return Promise.all(userIds.map(id => formatUser(guild, id)));
}

async function addPlayerRole(guild, userId) {
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return;
    const playerRoleId = member.guild.id === "498898363350253569"
        ? "1558178150796496997"
        : TOURNAMENT_PLAYER_ROLE_ID;
    await member.roles.add(playerRoleId).catch(err => {
        console.error(`Failed to add tournament player role to ${userId}:`, err.message);
    });
}

async function removePlayerRole(guild, userId) {
    const stillPlaying = await Tournament.exists({
        guildId: guild.id,
        status: { $in: ["registration", "registration_closed", "active"] },
        players: userId
    });
    if (stillPlaying) return;
    const member = await guild.members.fetch(userId).catch(() => null);
    if (!member) return;
    const playerRoleId = member.guild.id === "498898363350253569"
        ? "1558178150796496997"
        : TOURNAMENT_PLAYER_ROLE_ID;
    await member.roles.remove(playerRoleId).catch(err => {
        console.error(`Failed to remove tournament player role from ${userId}:`, err.message);
    });
}

async function removeTournamentRoles(guild, tournament) {
    const userIds = [...new Set([...tournament.players, ...(tournament.disqualified || [])])];
    await Promise.allSettled(userIds.map(userId => removePlayerRole(guild, userId)));
}

function canManageBans(member) {
    return member.permissions.has(PermissionFlagsBits.Administrator);
}

async function isTournamentBanned(guildId, userId) {
    return Boolean(await TournamentBan.exists({ guildId, userId }));
}

function successEmbed(title, description) {
    return new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`${title}`)
        .setDescription(description)
        .setTimestamp();
}

function errorEmbed(description) {
    return new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Error")
        .setDescription(description)
        .setTimestamp();
}

function infoEmbed(title, description) {
    return new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`${title}`)
        .setDescription(description)
        .setTimestamp();
}

async function sendEmbedPages(message, pages) {
    for (const page of pages) {
        const embed = new EmbedBuilder().setColor(EMBED_COLOR).setTimestamp();
        if (page.title) embed.setTitle(page.title);
        if (page.description) embed.setDescription(page.description);
        if (page.footer) embed.setFooter({ text: page.footer });
        await message.channel.send({ embeds: [embed], allowedMentions: { parse: [] } });
    }
}

function buildPagesFromLines(lines, title) {
    const pages = [];
    let current = "";
    for (const line of lines) {
        const addition = current.length === 0 ? line : `\n${line}`;
        if (current.length + addition.length > EMBED_DESCRIPTION_LIMIT) {
            if (current.length > 0) {
                pages.push({
                    title: pages.length === 0 ? title : `${title} • Page ${pages.length + 1}`,
                    description: current
                });
            }
            current = line;
        } else {
            current += addition;
        }
    }
    if (current.length > 0) {
        pages.push({
            title: pages.length === 0 ? title : `${title} • Page ${pages.length + 1}`,
            description: current
        });
    }
    return pages;
}

async function replyEmbed(message, embed) {
    return message.reply({ embeds: [embed], allowedMentions: { parse: [] } });
}

function getType(tournament) {
    return tournament.type === "DE" ? "DE" : "SE";
}

function isDE(tournament) {
    return getType(tournament) === "DE";
}

function getBracket(match) {
    return match.bracket || "W";
}

function typeName(tournament) {
    return isDE(tournament) ? "Double Elimination" : "Single Elimination";
}

function roundLabel(tournament, bracket, round) {
    if (!isDE(tournament)) return `Round ${round}`;
    if (bracket === "GF") return round === 2 ? "Grand Final Reset" : "Grand Final";
    if (bracket === "L") return `Losers Round ${round}`;
    return `Winners Round ${round}`;
}

const STATUS_LABELS = {
    registration: "Registration Open",
    registration_closed: "Registration Closed",
    completed: "Completed",
    cancelled: "Cancelled"
};

function describeStatus(tournament) {
    if (tournament.status !== "active") return STATUS_LABELS[tournament.status] || tournament.status;
    if (!isDE(tournament)) return `Round ${tournament.currentRound}`;
    const parts = [];
    if (!tournament.winnersFinished) parts.push(`Winners R${tournament.currentRound}`);
    if (!tournament.losersFinished && (tournament.losersRound || 0) > 0) parts.push(`Losers R${tournament.losersRound}`);
    if ((tournament.grandFinalRound || 0) > 0) {
        parts.push(tournament.grandFinalRound === 2 ? "Grand Final Reset" : "Grand Final");
    }
    return parts.join(" • ") || "In progress";
}

function parseDriveMode(value) {
    const v = (value || "").toLowerCase();
    return v === "manual" || v === "td" ? v : null;
}

function modeLabel(mode) {
    if (mode === "td") return "TD";
    if (mode === "manual") return "Manual";
    return null;
}

function getPlayerMode(tournament, userId) {
    const entry = (tournament.playerModes || []).find(e => e.userId === userId);
    return entry ? entry.mode : null;
}

function modeTag(tournament, userId) {
    const label = modeLabel(getPlayerMode(tournament, userId));
    return label ? ` [${label}]` : "";
}

function setPlayerMode(tournament, userId, mode) {
    tournament.playerModes = (tournament.playerModes || []).filter(e => e.userId !== userId);
    if (mode) tournament.playerModes.push({ userId, mode });
}

function removePlayerMode(tournament, userId) {
    tournament.playerModes = (tournament.playerModes || []).filter(e => e.userId !== userId);
}

function pairPlayersByMode(tournament, ids, sideOf = () => 0) {
    const pairs = [];
    const pairWithin = list => {
        const a = shuffle(list.filter(id => sideOf(id) === 0));
        const b = shuffle(list.filter(id => sideOf(id) !== 0));
        while (a.length > 0 && b.length > 0) pairs.push([a.pop(), b.pop()]);
        const rest = shuffle([...a, ...b]);
        while (rest.length > 1) pairs.push([rest.pop(), rest.pop()]);
        return rest;
    };
    const groups = new Map();
    for (const id of ids) {
        const key = getPlayerMode(tournament, id) || "none";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(id);
    }
    const cross = [];
    for (const list of groups.values()) cross.push(...pairWithin(list));
    const leftover = pairWithin(cross);
    return { pairs, leftover: leftover[0] || null };
}

function chooseByePlayers(tournament, players, byeCount) {
    if (byeCount <= 0) return [];
    const groups = new Map();
    for (const id of shuffle(players)) {
        const key = getPlayerMode(tournament, id) || "none";
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(id);
    }
    const byes = [];
    for (const list of shuffle([...groups.values()].filter(l => l.length % 2 === 1))) {
        if (byes.length < byeCount) byes.push(list.pop());
    }
    while (byes.length < byeCount) {
        const candidates = [...groups.values()].filter(l => l.length >= 2);
        if (candidates.length === 0) break;
        const list = candidates[Math.floor(Math.random() * candidates.length)];
        byes.push(list.pop());
        if (byes.length < byeCount) byes.push(list.pop());
    }
    if (byes.length < byeCount) {
        const remaining = shuffle([...groups.values()].flat());
        while (byes.length < byeCount && remaining.length > 0) byes.push(remaining.pop());
    }
    return byes;
}

function getRoundMatches(tournament, roundNumber, bracket = "W") {
    return tournament.matches.filter(match => getBracket(match) === bracket && match.round === roundNumber);
}

function getRoundWinners(tournament, roundNumber, bracket = "W") {
    const disqualified = tournament.disqualified || [];
    const winners = getRoundMatches(tournament, roundNumber, bracket)
        .filter(match => match.status === "completed" && match.winner && !disqualified.includes(match.winner))
        .map(match => match.winner);
    return [...new Set(winners)];
}

function getRoundLosers(tournament, roundNumber) {
    const disqualified = tournament.disqualified || [];
    const losers = [];
    for (const match of getRoundMatches(tournament, roundNumber, "W")) {
        if (match.status !== "completed" || match.resultType !== "normal" || !match.winner) continue;
        const loserId = match.player1 === match.winner ? match.player2 : match.player1;
        if (loserId && !disqualified.includes(loserId)) losers.push(loserId);
    }
    return [...new Set(losers)];
}

function isBracketRoundComplete(tournament, roundNumber, bracket = "W") {
    const matches = getRoundMatches(tournament, roundNumber, bracket);
    return matches.length > 0 && matches.every(match => match.status === "completed");
}

function isLosersRoundDone(tournament, roundNumber) {
    return getRoundMatches(tournament, roundNumber, "L").every(match => match.status === "completed");
}

function isWinnersRoundResolved(tournament, roundNumber) {
    const matches = getRoundMatches(tournament, roundNumber, "W");
    if (matches.length === 0) return Boolean(tournament.winnersFinished);
    return matches.every(match => match.status === "completed");
}

function getMaxWinnersRound(tournament) {
    let max = 0;
    for (const match of tournament.matches) {
        if (getBracket(match) === "W" && match.round > max) max = match.round;
    }
    return max;
}

function getLastLosersDropRound(tournament) {
    const maxW = getMaxWinnersRound(tournament);
    return maxW >= 2 ? 2 * (maxW - 1) : 1;
}

function getDropSourceRound(losersRound) {
    if (losersRound === 1) return 1;
    if (losersRound % 2 === 0) return losersRound / 2 + 1;
    return null;
}

function liveChampion(tournament, championId) {
    if (!championId) return null;
    return (tournament.disqualified || []).includes(championId) ? null : championId;
}

function isMatchActive(tournament, match) {
    const bracket = getBracket(match);
    if (bracket === "L") return match.round === (tournament.losersRound || 0);
    if (bracket === "GF") return match.round === (tournament.grandFinalRound || 0);
    return match.round === tournament.currentRound;
}

function getActiveMatches(tournament) {
    return tournament.matches.filter(match => isMatchActive(tournament, match));
}

function isMatchLocked(tournament, match) {
    if (!isDE(tournament)) return false;
    const bracket = getBracket(match);
    if (bracket === "W") return Boolean(tournament.winnersFinished);
    if (bracket === "L") return Boolean(tournament.losersFinished);
    return false;
}

async function createRound(tournament, players, roundNumber) {
    const bracketSize = nextPowerOfTwo(players.length);
    const byeCount = bracketSize - players.length;
    const byePlayers = chooseByePlayers(tournament, players, byeCount);
    const byeSet = new Set(byePlayers);
    const { pairs } = pairPlayersByMode(tournament, players.filter(id => !byeSet.has(id)));
    const matchIds = await getNextMatchIds(tournament.guildId, byePlayers.length + pairs.length);
    const newMatches = [];
    let idIndex = 0;
    for (const player of byePlayers) {
        newMatches.push({
            id: matchIds[idIndex++],
            tournamentId: tournament.id,
            bracket: "W",
            round: roundNumber,
            player1: player,
            player2: null,
            winner: player,
            status: "completed",
            resultType: "bye",
            createdAt: Date.now(),
            completedAt: Date.now()
        });
    }
    for (const [pairPlayer1, pairPlayer2] of pairs) {
        newMatches.push({
            id: matchIds[idIndex++],
            tournamentId: tournament.id,
            bracket: "W",
            round: roundNumber,
            player1: pairPlayer1,
            player2: pairPlayer2,
            winner: null,
            status: "pending",
            resultType: null,
            createdAt: Date.now(),
            completedAt: null
        });
    }
    tournament.matches.push(...newMatches);
    tournament.currentRound = roundNumber;
    return newMatches;
}

async function createLosersRound(tournament, roundNumber, survivors, dropIns) {
    const survivorSet = new Set(survivors);
    const { pairs, leftover: byePlayer } = pairPlayersByMode(
        tournament,
        [...survivors, ...dropIns],
        id => survivorSet.has(id) ? 0 : 1
    );
    const matchIds = await getNextMatchIds(tournament.guildId, pairs.length + (byePlayer ? 1 : 0));
    const newMatches = [];
    let idIndex = 0;
    if (byePlayer) {
        newMatches.push({
            id: matchIds[idIndex++],
            tournamentId: tournament.id,
            bracket: "L",
            round: roundNumber,
            player1: byePlayer,
            player2: null,
            winner: byePlayer,
            status: "completed",
            resultType: "bye",
            createdAt: Date.now(),
            completedAt: Date.now()
        });
    }
    for (const [p1, p2] of pairs) {
        newMatches.push({
            id: matchIds[idIndex++],
            tournamentId: tournament.id,
            bracket: "L",
            round: roundNumber,
            player1: p1,
            player2: p2,
            winner: null,
            status: "pending",
            resultType: null,
            createdAt: Date.now(),
            completedAt: null
        });
    }
    tournament.matches.push(...newMatches);
    tournament.losersRound = roundNumber;
    return newMatches;
}

async function createGrandFinalMatch(tournament, roundNumber, player1, player2) {
    const [id] = await getNextMatchIds(tournament.guildId, 1);
    const match = {
        id,
        tournamentId: tournament.id,
        bracket: "GF",
        round: roundNumber,
        player1,
        player2,
        winner: null,
        status: "pending",
        resultType: null,
        createdAt: Date.now(),
        completedAt: null
    };
    tournament.matches.push(match);
    tournament.grandFinalRound = roundNumber;
    return match;
}

function finishTournament(tournament, winnerId, events) {
    tournament.status = "completed";
    tournament.winner = winnerId || null;
    tournament.completedAt = Date.now();
    events.push(winnerId ? { type: "winner", winner: winnerId } : { type: "noWinner" });
}

async function advanceSingleElimination(tournament) {
    const currentRound = tournament.currentRound;
    if (!isBracketRoundComplete(tournament, currentRound, "W")) return [];
    const winners = getRoundWinners(tournament, currentRound, "W");
    const events = [];
    if (winners.length <= 1) {
        finishTournament(tournament, winners[0] || null, events);
        await saveTournament(tournament);
        return events;
    }
    const nextRound = currentRound + 1;
    const matches = await createRound(tournament, winners, nextRound);
    await saveTournament(tournament);
    return [{ type: "nextRound", bracket: "W", round: nextRound, matches }];
}

async function advanceLosersBracket(tournament, events) {
    let changed = false;
    while (!tournament.losersFinished) {
        const previous = tournament.losersRound || 0;
        if (previous > 0 && !isLosersRoundDone(tournament, previous)) break;
        const survivors = previous > 0 ? getRoundWinners(tournament, previous, "L") : [];
        if (tournament.winnersFinished && previous >= getLastLosersDropRound(tournament) && survivors.length <= 1) {
            tournament.losersFinished = true;
            tournament.losersChampion = survivors[0] || null;
            changed = true;
            break;
        }
        const round = previous + 1;
        const sourceRound = getDropSourceRound(round);
        let dropIns = [];
        if (sourceRound !== null) {
            if (!isWinnersRoundResolved(tournament, sourceRound)) break;
            dropIns = getRoundLosers(tournament, sourceRound);
        }
        const matches = await createLosersRound(tournament, round, survivors, dropIns);
        changed = true;
        if (matches.length > 0) {
            events.push({ type: "nextRound", bracket: "L", round, matches });
        }
    }
    return changed;
}

async function advanceGrandFinal(tournament, events) {
    const winnersChamp = liveChampion(tournament, tournament.winnersChampion);
    const losersChamp = liveChampion(tournament, tournament.losersChampion);
    const gfRound = tournament.grandFinalRound || 0;
    if (gfRound === 0) {
        if (winnersChamp && losersChamp) {
            const match = await createGrandFinalMatch(tournament, 1, winnersChamp, losersChamp);
            events.push({ type: "nextRound", bracket: "GF", round: 1, matches: [match] });
            return true;
        }
        finishTournament(tournament, winnersChamp || losersChamp || null, events);
        return true;
    }
    if (!isBracketRoundComplete(tournament, gfRound, "GF")) return false;
    const match = getRoundMatches(tournament, gfRound, "GF")[0];
    if (!match.winner) {
        finishTournament(tournament, null, events);
        return true;
    }
    finishTournament(tournament, match.winner, events);
    return true;
}

async function advanceDoubleElimination(tournament) {
    const events = [];
    let progressed = true;
    while (progressed && tournament.status === "active") {
        progressed = false;
        if (!tournament.winnersFinished && isBracketRoundComplete(tournament, tournament.currentRound, "W")) {
            const winners = getRoundWinners(tournament, tournament.currentRound, "W");
            if (winners.length <= 1) {
                tournament.winnersFinished = true;
                tournament.winnersChampion = winners[0] || null;
            } else {
                const matches = await createRound(tournament, winners, tournament.currentRound + 1);
                events.push({ type: "nextRound", bracket: "W", round: tournament.currentRound, matches });
            }
            progressed = true;
        }
        if (!tournament.losersFinished && await advanceLosersBracket(tournament, events)) {
            progressed = true;
        }
        if (tournament.winnersFinished && tournament.losersFinished) {
            if (await advanceGrandFinal(tournament, events)) progressed = true;
        }
    }
    await saveTournament(tournament);
    return events;
}

async function advanceTournament(tournament) {
    if (isDE(tournament)) return advanceDoubleElimination(tournament);
    return advanceSingleElimination(tournament);
}

async function formatMatch(guild, match, tournament = null) {
    const [player1, player2] = await Promise.all([
        match.player1 ? formatUser(guild, match.player1).then(u => u + (tournament ? modeTag(tournament, match.player1) : "")) : Promise.resolve("**BYE**"),
        match.player2 ? formatUser(guild, match.player2).then(u => u + (tournament ? modeTag(tournament, match.player2) : "")) : Promise.resolve("**BYE**")
    ]);
    let result;
    if (match.resultType === "bye") {
        result = `**BYE →** ${await formatUser(guild, match.winner)}`;
    } else if (match.resultType === "disqualification") {
        result = match.winner
            ? `**DQ →** ${await formatUser(guild, match.winner)}`
            : "**DQ**";
    } else if (match.status === "completed") {
        result = `**Winner:** ${await formatUser(guild, match.winner)}`;
    } else {
        result = "**Pending**";
    }
    return `\`${match.id}\`\n${player1} vs ${player2}\n${result}`;
}

async function createTournament(message, args) {
    const requiredRoleId = message.guild.id === "498898363350253569"
        ? "778855335632699432"
        : TOURNAMENT_ORGANISER_ROLE_ID;
    if (!message.member.roles.cache.has(requiredRoleId)) {
        return replyEmbed(message, errorEmbed("You dont have the required role to create tournaments."));
    }
    const usage = "Usage: `!tournament create <SE|DE> <max_players> <name>`\n\n" +
        "`SE` = Single Elimination, `DE` = Double Elimination\n\n" +
        "Example: `!tournament create DE 16 Valorant Cup`";
    if (args.length < 3) {
        return replyEmbed(message, errorEmbed(usage));
    }
    const type = args[0].toUpperCase();
    if (type !== "SE" && type !== "DE") {
        return replyEmbed(message, errorEmbed(`Tournament type must be \`SE\` or \`DE\`.\n\n${usage}`));
    }
    const maxPlayers = Number(args[1]);
    if (!Number.isInteger(maxPlayers) || maxPlayers < 2) {
        return replyEmbed(message, errorEmbed("Maximum players must be a whole number of at least 2."));
    }
    const name = args.slice(2).join(" ");
    const tournamentId = await getNextTournamentId(message.guild.id);
    const tournament = {
        id: tournamentId,
        name,
        type,
        guildId: message.guild.id,
        channelId: message.channel.id,
        hostId: message.author.id,
        maxPlayers,
        players: [],
        disqualified: [],
        matches: [],
        currentRound: 0,
        losersRound: 0,
        grandFinalRound: 0,
        winnersFinished: false,
        losersFinished: false,
        winnersChampion: null,
        losersChampion: null,
        winner: null,
        status: "registration",
        createdAt: Date.now(),
        startedAt: null,
        completedAt: null,
        cancelledAt: null
    };
    await saveTournament(tournament);
    const host = await formatUser(message.guild, message.author.id);
    const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Tournament Created")
        .setDescription(`**${name}**`)
        .addFields(
            { name: "Tournament ID", value: `\`${tournamentId}\``, inline: true },
            { name: "Type", value: typeName(tournament), inline: true },
            { name: "Host", value: host, inline: true },
            { name: "Players", value: `0/${maxPlayers}`, inline: true },
            { name: "Registration", value: `Use \`!tournament register ${tournamentId} <manual|td>\` with a screenshot of your game profile attached. Don't use \`<>\`.`, inline: false }
        )
        .setTimestamp();
    return replyEmbed(message, embed);
}

function getProfileScreenshot(message) {
    return message.attachments.find(a =>
        (a.contentType && a.contentType.startsWith("image/")) ||
        /\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(a.name || a.url || "")
    ) || null;
}

async function postProfileScreenshot(message, tournament, playerId, attachment, mode) {
    const screenshotChannelId = message.guild.id === "498898363350253569"
        ? "1558176802172829807"
        : PROFILE_SCREENSHOT_CHANNEL_ID;
    const channel = await message.guild.channels.fetch(screenshotChannelId).catch(() => null);
    const ext = (attachment.name || "").match(/\.(png|jpe?g|webp|gif)$/i)?.[0] || ".png";
    const fileName = `profile-${playerId}${ext}`;
    const file = new AttachmentBuilder(attachment.url, { name: fileName });
    const player = await formatUser(message.guild, playerId);
    const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Tournament Profile Screenshot")
        .addFields(
            { name: "Player", value: player, inline: true },
            { name: "Tournament", value: `${tournament.name} (\`${tournament.id}\`)`, inline: true },
            { name: "Driving Mode", value: modeLabel(mode) || "Unknown", inline: true }
        )
        .setImage(`attachment://${fileName}`)
        .setTimestamp();
    if (playerId !== message.author.id) {
        embed.addFields({ name: "Registered By", value: await formatUser(message.guild, message.author.id), inline: true });
    }
    await channel.send({ embeds: [embed], files: [file], allowedMentions: { parse: [] } });
}

async function registerPlayer(message, args) {
    const usage = "Usage: `!tournament register <tournament_id> <manual|td>`\n\n" +
        "Choose your driving mode (`manual` or `td`) and attach a screenshot of your profile to the message.";
    if (!args[0] || !args[1]) {
        return replyEmbed(message, errorEmbed(usage));
    }
    const mode = parseDriveMode(args[1]);
    if (!mode) {
        return replyEmbed(message, errorEmbed(`Driving mode must be \`manual\` or \`td\`.\n\n${usage}`));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    const isHost = tournament.hostId === message.author.id;
    let playerId = message.author.id;
    if (args[2]) {
        const mentionedId = getUserIdFromMention(args[2]);
        if (!mentionedId) return replyEmbed(message, errorEmbed("Please mention a valid Discord user."));
        playerId = mentionedId;
    }
    const registeringOther = playerId !== message.author.id;
    if (registeringOther && !isHost) {
        return replyEmbed(message, errorEmbed("Only the tournament host can register another player."));
    }
    const canRegister = tournament.status === "registration" ||
        (tournament.status === "registration_closed" && isHost && registeringOther);
    if (!canRegister) {
        const message_ = tournament.status === "registration_closed"
            ? "Registration is closed. Only the host can add a player directly, and only before the tournament starts."
            : "Registration is closed for this tournament.";
        return replyEmbed(message, errorEmbed(message_));
    }
    if (tournament.disqualified?.includes(playerId)) {
        const user = await formatUser(message.guild, playerId);
        return replyEmbed(message, errorEmbed(`${user} has been disqualified from this tournament and cannot register.`));
    }
    if (tournament.players.includes(playerId)) {
        const user = await formatUser(message.guild, playerId);
        return replyEmbed(message, errorEmbed(`${user} is already registered.`));
    }
    if (await isTournamentBanned(message.guild.id, playerId)) {
        const user = await formatUser(message.guild, playerId);
        return replyEmbed(message, errorEmbed(`${user} is banned from tournaments and cannot register.`));
    }
    if (tournament.players.length >= tournament.maxPlayers) {
        return replyEmbed(message, errorEmbed("This tournament is already full."));
    }
    const screenshot = getProfileScreenshot(message);
    if (!registeringOther && !screenshot) {
        return replyEmbed(message, errorEmbed(
            "You must attach a screenshot of your profile to the registration message.\n\n" +
            `Usage: \`!tournament register ${tournament.id} [manual|td]\` with an image attached.`
        ));
    }
    if (screenshot) {
        try {
            await postProfileScreenshot(message, tournament, playerId, screenshot, mode);
        } catch (err) {
            console.error("Failed to post profile screenshot:", err);
            return replyEmbed(message, errorEmbed(
                "Could not post your profile screenshot, so the registration was not completed. Please try again or contact the host."
            ));
        }
    }
    tournament.players.push(playerId);
    setPlayerMode(tournament, playerId, mode);
    await saveTournament(tournament);
    await addPlayerRole(message.guild, playerId);
    const user = await formatUser(message.guild, playerId);
    return replyEmbed(message, successEmbed(
        "Player Registered",
        `${user} has been registered for **${tournament.name}**.\n\nDriving mode: **${modeLabel(mode)}**\nPlayers: **${tournament.players.length}/${tournament.maxPlayers}**`
    ));
}

async function leaveTournament(message, args) {
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament leave <tournament_id>`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.status !== "registration" && tournament.status !== "registration_closed") {
        return replyEmbed(message, errorEmbed("You can only leave a tournament before it starts."));
    }
    if (!tournament.players.includes(message.author.id)) {
        return replyEmbed(message, errorEmbed("You are not registered for this tournament."));
    }
    tournament.players = tournament.players.filter(p => p !== message.author.id);
    removePlayerMode(tournament, message.author.id);
    await saveTournament(tournament);
    await removePlayerRole(message.guild, message.author.id);
    return replyEmbed(message, successEmbed(
        "Left Tournament",
        `You have left **${tournament.name}**.\n\nPlayers: **${tournament.players.length}/${tournament.maxPlayers}**`
    ));
}

async function closeRegistration(message, args) {
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament registrationClose <tournament_id>`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can close registration."));
    }
    if (tournament.status !== "registration") {
        return replyEmbed(message, errorEmbed("Registration is already closed."));
    }
    tournament.status = "registration_closed";
    await saveTournament(tournament);
    return replyEmbed(message, new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Registration Closed")
        .setDescription(`Registration for **${tournament.name}** has been closed.`)
        .addFields({ name: "Registered Players", value: `${tournament.players.length}`, inline: true })
        .setTimestamp()
    );
}

async function showParticipants(message, args) {
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament participants <tournament_id>`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.players.length === 0) {
        return replyEmbed(message, new EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle(`${tournament.name} - Participants`)
            .setDescription("No participants yet.")
            .addFields({ name: "Players", value: `0/${tournament.maxPlayers}`, inline: true })
            .setTimestamp()
        );
    }
    const usernames = await formatUsers(message.guild, tournament.players);
    const lines = tournament.players.map((player, i) => {
        const isDQ = tournament.disqualified?.includes(player);
        return `${i + 1}. ${usernames[i]}${modeTag(tournament, player)}${isDQ ? " **Disqualified**" : ""}`;
    });
    const pages = buildPagesFromLines(lines, `${tournament.name} - Participants`);
    pages[0].description = `**Players:** ${tournament.players.length}/${tournament.maxPlayers}\n\n${pages[0].description}`;
    return sendEmbedPages(message, pages);
}

async function listTournaments(message) {
    const activeTournaments = await Tournament.find({
        guildId: message.guild.id,
        status: { $in: ["registration", "registration_closed", "active"] }
    }).sort({ createdAt: -1 }).lean();
    if (activeTournaments.length === 0) {
        return replyEmbed(message, new EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle("Active Tournaments")
            .setDescription("There are currently no active tournaments in this server.")
            .setTimestamp()
        );
    }
    const lines = await Promise.all(activeTournaments.map(async tournament => {
        const status = describeStatus(tournament);
        const host = await formatUser(message.guild, tournament.hostId);
        return `**${tournament.name}**\n` +
            `ID: \`${tournament.id}\`\n` +
            `Type: ${typeName(tournament)}\n` +
            `Host: ${host}\n` +
            `Players: **${tournament.players.length}/${tournament.maxPlayers}**\n` +
            `Status: ${status}`;
    }));
    const pages = buildPagesFromLines(lines, "Active Tournaments");
    return sendEmbedPages(message, pages);
}

async function tournamentHistory(message) {
    const completed = await Tournament.find({
        guildId: message.guild.id,
        status: "completed"
    }).sort({ completedAt: -1 }).lean();
    if (completed.length === 0) {
        return replyEmbed(message, infoEmbed(
            "No Tournament History",
            "No tournaments have been completed in this server yet."
        ));
    }
    const lines = await Promise.all(completed.map(async tournament => {
        const winner = tournament.winner ? await formatUser(message.guild, tournament.winner) : "No winner";
        const totalPlayers = tournament.players.length + (tournament.disqualified?.length || 0);
        const completedDate = tournament.completedAt
            ? `<t:${Math.floor(tournament.completedAt / 1000)}:D>`
            : "Unknown date";
        return `**${tournament.name}**\n` +
            `ID: \`${tournament.id}\`\n` +
            `Type: ${typeName(tournament)}\n` +
            `Winner: ${winner}\n` +
            `Players: **${totalPlayers}**\n` +
            `Completed: ${completedDate}`;
    }));
    const pages = buildPagesFromLines(lines, "Tournament History");
    return sendEmbedPages(message, pages);
}

async function disqualifyPlayer(message, args) {
    if (args.length < 2) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament disqualify <tournament_id> @player`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can disqualify participants."));
    }
    if (tournament.status === "completed") {
        return replyEmbed(message, errorEmbed("This tournament has already been completed."));
    }
    if (tournament.status === "cancelled") {
        return replyEmbed(message, errorEmbed("This tournament has been cancelled."));
    }
    const playerId = getUserIdFromMention(args[1]);
    if (!playerId) {
        return replyEmbed(message, errorEmbed("Please mention the participant you want to disqualify."));
    }
    if (!tournament.players.includes(playerId)) {
        return replyEmbed(message, errorEmbed("That user is not a participant in this tournament."));
    }
    if (tournament.disqualified?.includes(playerId)) {
        return replyEmbed(message, errorEmbed("That participant is already disqualified."));
    }
    const player = await formatUser(message.guild, playerId);
    if (tournament.status === "registration" || tournament.status === "registration_closed") {
        tournament.players = tournament.players.filter(p => p !== playerId);
        removePlayerMode(tournament, playerId);
        tournament.disqualified.push(playerId);
        await saveTournament(tournament);
        await removePlayerRole(message.guild, playerId);
        return replyEmbed(message, new EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle("Participant Disqualified")
            .setDescription(`${player} has been disqualified from **${tournament.name}**.`)
            .addFields({ name: "Remaining Players", value: `${tournament.players.length}/${tournament.maxPlayers}`, inline: true })
            .setTimestamp()
        );
    }
    const activeMatches = getActiveMatches(tournament);
    const playerMatches = activeMatches.filter(m => m.player1 === playerId || m.player2 === playerId);
    const pendingMatches = playerMatches.filter(m => m.status === "pending");
    if (!isDE(tournament)) {
        if (playerMatches.length === 0) {
            return replyEmbed(message, errorEmbed("This participant does not have a match in the current round."));
        }
        const blockingMatches = pendingMatches.length === 0
            ? playerMatches
            : playerMatches.filter(m => m.status === "completed" && m.winner === playerId);
        if (blockingMatches.length > 0) {
            const blockingIds = blockingMatches.map(m => `\`${m.id}\``).join(", ");
            return replyEmbed(message, errorEmbed(
                `${player}'s ${blockingMatches.length > 1 ? "matches" : "match"} ${blockingIds} ${blockingMatches.length > 1 ? "have" : "has"} already been completed.\n\n` +
                "A completed current-round match cannot be changed by disqualification."
            ));
        }
    }
    const forfeits = pendingMatches.map(match => ({
        match,
        opponentId: match.player1 === playerId ? match.player2 : match.player1
    }));
    tournament.disqualified.push(playerId);
    tournament.players = tournament.players.filter(p => p !== playerId);
    for (const { match, opponentId } of forfeits) {
        match.status = "completed";
        match.winner = opponentId || null;
        match.resultType = "disqualification";
        match.completedAt = Date.now();
    }
    await saveTournament(tournament);
    await removePlayerRole(message.guild, playerId);
    const opponentLines = await Promise.all(
        forfeits
            .filter(f => f.opponentId)
            .map(async f => `${await formatUser(message.guild, f.opponentId)} automatically advances.`)
    );
    const opponentText = opponentLines.length > 0 ? `\n\n${opponentLines.join("\n")}` : "";
    const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Participant Disqualified")
        .setDescription(`${player} has been disqualified from **${tournament.name}**.${opponentText}`)
        .setTimestamp();
    if (forfeits.length > 0) {
        embed.addFields({
            name: forfeits.length > 1 ? "Matches" : "Match",
            value: forfeits.map(f => `\`${f.match.id}\``).join(", "),
            inline: true
        });
    }
    await replyEmbed(message, embed);
    const events = await advanceTournament(tournament);
    if (events.length === 0) return;
    return sendAdvanceMessage(message, tournament, events);
}

async function swapPlayer(message, args) {
    if (args.length < 3) {
        return replyEmbed(message, errorEmbed(
            "Usage: `!tournament swap <tournament_id> @player1 @player2 [manual|td]`\n\nPlayer 1 is removed and Player 2 takes their place. Player 2 gets Player 1\'s driving mode unless one is given."
        ));
    }
    const outId = getUserIdFromMention(args[1]);
    const inId = getUserIdFromMention(args[2]);
    if (!outId || !inId) {
        return replyEmbed(message, errorEmbed("Please mention both players."));
    }
    const modeOverride = args[3] ? parseDriveMode(args[3]) : null;
    if (args[3] && !modeOverride) {
        return replyEmbed(message, errorEmbed("Driving mode must be `manual` or `td`."));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can swap players."));
    }
    if (tournament.status === "completed") {
        return replyEmbed(message, errorEmbed("This tournament has already been completed."));
    }
    if (tournament.status === "cancelled") {
        return replyEmbed(message, errorEmbed("This tournament has been cancelled."));
    }
    if (outId === inId) {
        return replyEmbed(message, errorEmbed("Player 1 and Player 2 must be different users."));
    }
    if (!tournament.players.includes(outId)) {
        return replyEmbed(message, errorEmbed("Player 1 is not a participant in this tournament."));
    }
    if (tournament.status !== "active" && tournament.players.includes(inId)) {
        return replyEmbed(message, errorEmbed("Player 2 is already registered in this tournament."));
    }
    if (tournament.disqualified?.includes(inId)) {
        return replyEmbed(message, errorEmbed("Player 2 has been disqualified from this tournament and cannot be added."));
    }
    if (!tournament.players.includes(inId) && await isTournamentBanned(message.guild.id, inId)) {
        return replyEmbed(message, errorEmbed("Player 2 is banned from tournaments and cannot be added."));
    }
    const inMember = await message.guild.members.fetch(inId).catch(() => null);
    if (!inMember) {
        return replyEmbed(message, errorEmbed("Player 2 is not in this server."));
    }
    if (inMember.user.bot) {
        return replyEmbed(message, errorEmbed("Bots cannot be added to a tournament."));
    }
    let affectedMatch = null;
    if (tournament.status === "active") {
        const activeMatches = getActiveMatches(tournament);
        const hasOut = m => m.player1 === outId || m.player2 === outId;
        const playerMatch = activeMatches.find(m => m.status === "pending" && hasOut(m)) || activeMatches.find(hasOut);
        if (!playerMatch) {
            return replyEmbed(message, errorEmbed(
                isDE(tournament)
                    ? "Player 1 does not have a match in an active round."
                    : "Player 1 does not have a match in the current round."
            ));
        }
        if (playerMatch.status === "completed" && playerMatch.resultType !== "bye") {
            return replyEmbed(message, errorEmbed(
                `Match \`${playerMatch.id}\` has already been completed.\n\n` +
                "A completed match cannot be changed by a swap."
            ));
        }
        if (playerMatch.player1 === inId || playerMatch.player2 === inId) {
            return replyEmbed(message, errorEmbed("Player 2 is already in that match."));
        }
        const doubleBooked = activeMatches.find(m =>
            m.id !== playerMatch.id && m.status === "pending" && (m.player1 === inId || m.player2 === inId)
        );
        if (doubleBooked) {
            return replyEmbed(message, errorEmbed(
                `Player 2 is already playing in match \`${doubleBooked.id}\` and cannot be booked into another match at the same time.`
            ));
        }
        if (playerMatch.player1 === outId) {
            playerMatch.player1 = inId;
        } else {
            playerMatch.player2 = inId;
        }
        if (playerMatch.resultType === "bye") {
            playerMatch.winner = inId;
        }
        affectedMatch = playerMatch;
    }
    const outMode = getPlayerMode(tournament, outId);
    if (tournament.players.includes(inId)) {
        tournament.players = tournament.players.filter(p => p !== outId);
        removePlayerMode(tournament, outId);
    } else {
        tournament.players = tournament.players.map(p => p === outId ? inId : p);
        removePlayerMode(tournament, outId);
        setPlayerMode(tournament, inId, modeOverride || outMode);
    }
    await saveTournament(tournament);
    await removePlayerRole(message.guild, outId);
    await addPlayerRole(message.guild, inId);
    const [outUser, inUser] = await formatUsers(message.guild, [outId, inId]);
    const embed = new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Player Swapped")
        .setDescription(`**${tournament.name}**`)
        .addFields(
            { name: "Removed", value: outUser, inline: true },
            { name: "Added", value: inUser, inline: true }
        )
        .setTimestamp();
    if (affectedMatch) {
        embed.addFields({
            name: `Updated Match (${roundLabel(tournament, getBracket(affectedMatch), affectedMatch.round)})`,
            value: await formatMatch(message.guild, affectedMatch, tournament),
            inline: false
        });
    }
    return replyEmbed(message, embed);
}

async function randomLoser(message, args) {
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament randomloser <tournament_id> [round]`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can pick a random loser."));
    }
    if (isDE(tournament)) {
        return replyEmbed(message, errorEmbed("Random loser is only available for single elimination tournaments."));
    }
    if (tournament.matches.length === 0) {
        return replyEmbed(message, errorEmbed("This tournament has no matches yet."));
    }
    let round = tournament.currentRound;
    if (args[1] !== undefined) {
        round = Number(args[1]);
        if (!Number.isInteger(round) || round < 1) {
            return replyEmbed(message, errorEmbed("Round must be a whole number of at least 1."));
        }
    }
    const losers = [];
    for (const match of getRoundMatches(tournament, round)) {
        if (match.status !== "completed" || match.resultType !== "normal") continue;
        const loserId = match.player1 === match.winner ? match.player2 : match.player1;
        if (!loserId || tournament.disqualified?.includes(loserId)) continue;
        losers.push({ playerId: loserId, matchId: match.id });
    }
    if (losers.length === 0) {
        return replyEmbed(message, errorEmbed(`There are no losers to pick from in Round ${round} yet.`));
    }
    const pick = losers[Math.floor(Math.random() * losers.length)];
    const loser = await formatUser(message.guild, pick.playerId);
    return replyEmbed(message, new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Random Loser")
        .setDescription(`**${tournament.name}** - Round ${round}`)
        .addFields(
            { name: "Picked", value: loser, inline: false },
            { name: "Lost In Match", value: `\`${pick.matchId}\``, inline: true },
            { name: "Pool Size", value: `${losers.length}`, inline: true }
        )
        .setTimestamp()
    );
}

async function myMatch(message, args) {
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament mymatch <tournament_id>`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.status !== "active") {
        return replyEmbed(message, errorEmbed("This tournament is not currently active."));
    }
    const matches = getActiveMatches(tournament)
        .filter(m => m.player1 === message.author.id || m.player2 === message.author.id);
    if (matches.length === 0) {
        return replyEmbed(message, infoEmbed(
            "No Match Found",
            isDE(tournament)
                ? `You don't have a match in an active round of **${tournament.name}** right now.`
                : `You don't have a match in the current round of **${tournament.name}**.`
        ));
    }
    const formattedMatches = await Promise.all(matches.map(async match =>
        `**${roundLabel(tournament, getBracket(match), match.round)}**\n${await formatMatch(message.guild, match, tournament)}`
    ));
    return replyEmbed(message, new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle(`${matches.length > 1 ? "Your Matches" : "Your Match"} - ${tournament.name}`)
        .setDescription(formattedMatches.join("\n\n"))
        .setTimestamp()
    );
}

async function startTournament(message, args) {
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament start <tournament_id>`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can start the tournament."));
    }
    if (tournament.status !== "registration" && tournament.status !== "registration_closed") {
        return replyEmbed(message, errorEmbed("This tournament cannot be started."));
    }
    if (tournament.players.length < 2) {
        return replyEmbed(message, errorEmbed("At least 2 players must register before starting."));
    }
    tournament.status = "active";
    tournament.startedAt = Date.now();
    const matches = await createRound(tournament, tournament.players, 1);
    await saveTournament(tournament);
    const lines = await Promise.all(matches.map(match => formatMatch(message.guild, match, tournament)));
    const pages = buildPagesFromLines(lines, `${tournament.name} - ${roundLabel(tournament, "W", 1)}`);
    pages[0].description =
        `**Format:** ${typeName(tournament)}\n**Players:** ${tournament.players.length}\n**Bracket:** Randomized (same driving mode matched first)\n\n${pages[0].description}`;
    if (isDE(tournament)) {
        pages[pages.length - 1].description +=
            "\n\nLosers bracket rounds are generated automatically as winners bracket rounds finish.";
    }
    pages[pages.length - 1].description += "\n\nHost: use `!match result <match_id> @winner` when a match finishes.";
    return sendEmbedPages(message, pages);
}

async function cancelTournament(message, args) {
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament cancel <tournament_id>`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can cancel the tournament."));
    }
    if (tournament.status === "completed" || tournament.status === "cancelled") {
        return replyEmbed(message, errorEmbed("This tournament has already ended."));
    }
    tournament.status = "cancelled";
    tournament.cancelledAt = Date.now();
    await saveTournament(tournament);
    await replyEmbed(message, new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Tournament Cancelled")
        .setDescription(`**${tournament.name}** has been cancelled.`)
        .addFields({ name: "Tournament ID", value: `\`${tournament.id}\``, inline: true })
        .setTimestamp()
    );
    return removeTournamentRoles(message.guild, tournament);
}

async function banPlayer(message, args) {
    if (!canManageBans(message.member)) {
        return replyEmbed(message, errorEmbed("You need the **Administrator** permission to ban players from tournaments."));
    }
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament ban @player`"));
    }
    const userId = parseUserId(args[0]);
    if (!userId) return replyEmbed(message, errorEmbed("Please mention a valid Discord user."));
    const user = await formatUser(message.guild, userId);
    if (await isTournamentBanned(message.guild.id, userId)) {
        return replyEmbed(message, errorEmbed(`${user} is already banned from tournaments.`));
    }
    await TournamentBan.create({ guildId: message.guild.id, userId, bannedBy: message.author.id });
    return replyEmbed(message, successEmbed(
        "Player Banned",
        `${user} can no longer register for tournaments.\n\nTournaments they are already in are not affected.`
    ));
}

async function unbanPlayer(message, args) {
    if (!canManageBans(message.member)) {
        return replyEmbed(message, errorEmbed("You need the **Administrator** permission to unban players from tournaments."));
    }
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament unban @player`"));
    }
    const userId = parseUserId(args[0]);
    if (!userId) return replyEmbed(message, errorEmbed("Please mention a valid Discord user."));
    const user = await formatUser(message.guild, userId);
    const { deletedCount } = await TournamentBan.deleteOne({ guildId: message.guild.id, userId });
    if (deletedCount === 0) {
        return replyEmbed(message, errorEmbed(`${user} is not banned from tournaments.`));
    }
    return replyEmbed(message, successEmbed("Player Unbanned", `${user} can register for tournaments again.`));
}

async function purgeTournaments(message) {
    if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
        return replyEmbed(message, errorEmbed("You need the **Administrator** permission to purge tournaments."));
    }
    const { deletedCount } = await Tournament.deleteMany({
        guildId: message.guild.id,
        status: { $in: ["completed", "cancelled"] }
    });
    if (deletedCount === 0) {
        return replyEmbed(message, infoEmbed(
            "Nothing to Purge",
            "There are no completed or cancelled tournaments to remove."
        ));
    }
    return replyEmbed(message, successEmbed(
        "Tournaments Purged",
        `Removed **${deletedCount}** completed/cancelled tournament(s) from storage.`
    ));
}

async function showBrackets(message, args) {
    if (!args[0]) {
        return replyEmbed(message, errorEmbed("Usage: `!tournament brackets <tournament_id>`"));
    }
    const tournament = await getTournament(message.guild.id, args[0].toUpperCase());
    if (!tournament) return replyEmbed(message, errorEmbed("Tournament not found."));
    const host = await formatUser(message.guild, tournament.hostId);
    const pages = [];
    if (tournament.status === "registration" || tournament.status === "registration_closed") {
        const usernames = await formatUsers(message.guild, tournament.players);
        const lines = tournament.players.length > 0
            ? tournament.players.map((player, i) => {
                const isDQ = tournament.disqualified?.includes(player);
                return `${i + 1}. ${usernames[i]}${modeTag(tournament, player)}${isDQ ? " **Disqualified**" : ""}`;
            })
            : ["No players registered yet."];
        const status = STATUS_LABELS[tournament.status];
        pages.push(...buildPagesFromLines(lines, `${tournament.name} - Participants`));
        pages[0].description =
            `**ID:** \`${tournament.id}\`\n**Type:** ${typeName(tournament)}\n**Host:** ${host}\n**Status:** ${status}\n` +
            `**Players:** ${tournament.players.length}/${tournament.maxPlayers}\n\n${pages[0].description}`;
        return sendEmbedPages(message, pages);
    }
    if (tournament.status === "cancelled") {
        return replyEmbed(message, new EmbedBuilder()
            .setColor(EMBED_COLOR)
            .setTitle(`${tournament.name}`)
            .setDescription("This tournament has been cancelled.")
            .addFields(
                { name: "Tournament ID", value: `\`${tournament.id}\``, inline: true },
                { name: "Type", value: typeName(tournament), inline: true },
                { name: "Host", value: host, inline: true }
            )
            .setTimestamp()
        );
    }
    const groups = new Map();
    for (const match of tournament.matches) {
        const bracket = getBracket(match);
        const key = `${bracket}:${match.round}`;
        if (!groups.has(key)) groups.set(key, { bracket, round: match.round, matches: [] });
        groups.get(key).matches.push(match);
    }
    const bracketOrder = { W: 0, L: 1, GF: 2 };
    const sortedGroups = [...groups.values()].sort((a, b) =>
        bracketOrder[a.bracket] - bracketOrder[b.bracket] || a.round - b.round
    );
    for (const group of sortedGroups) {
        const roundLines = await Promise.all(group.matches.map(match => formatMatch(message.guild, match, tournament)));
        pages.push(...buildPagesFromLines(
            roundLines,
            `${tournament.name} - ${roundLabel(tournament, group.bracket, group.round)}`
        ));
    }
    if (tournament.status === "completed") {
        const winner = tournament.winner ? await formatUser(message.guild, tournament.winner) : "No winner";
        pages.unshift({
            title: `${tournament.name} - Tournament Complete`,
            description:
                `**Tournament ID:** \`${tournament.id}\`\n**Type:** ${typeName(tournament)}\n**Host:** ${host}\n**Status:** Completed\n\n` +
                `**Winner:** ${winner}`
        });
    } else {
        pages.unshift({
            title: `${tournament.name} - Brackets`,
            description:
                `**Tournament ID:** \`${tournament.id}\`\n**Type:** ${typeName(tournament)}\n**Host:** ${host}\n` +
                `**Status:** ${describeStatus(tournament)}\n` +
                `**Players:** ${tournament.players.length}/${tournament.maxPlayers}`
        });
    }
    return sendEmbedPages(message, pages);
}

async function findMatch(guildId, matchId) {
    const tournament = await Tournament.findOne({ guildId, "matches.id": matchId }).lean();
    if (!tournament) return null;
    const match = tournament.matches.find(m => m.id === matchId);
    return match ? { tournament, match } : null;
}

async function sendAdvanceMessage(message, tournament, events) {
    let ended = false;
    for (const event of events) {
        if (event.type === "winner") {
            const winner = await formatUser(message.guild, event.winner);
            await replyEmbed(message, new EmbedBuilder()
                .setColor(EMBED_COLOR)
                .setTitle("Tournament Complete!")
                .setDescription(`**${tournament.name}** has been completed.`)
                .addFields(
                    { name: "Winner", value: winner, inline: false },
                    { name: "Type", value: typeName(tournament), inline: true },
                    { name: "Tournament ID", value: `\`${tournament.id}\``, inline: true }
                )
                .setTimestamp()
            );
            ended = true;
        } else if (event.type === "noWinner") {
            await replyEmbed(message, new EmbedBuilder()
                .setColor(EMBED_COLOR)
                .setTitle("Tournament Complete!")
                .setDescription(`**${tournament.name}** has ended with no winner because every remaining player was disqualified.`)
                .addFields({ name: "Tournament ID", value: `\`${tournament.id}\``, inline: true })
                .setTimestamp()
            );
            ended = true;
        } else if (event.type === "nextRound") {
            const label = roundLabel(tournament, event.bracket, event.round);
            const lines = await Promise.all(event.matches.map(match => formatMatch(message.guild, match, tournament)));
            const pages = buildPagesFromLines(lines, `${tournament.name} - ${label}`);
            let intro;
            if (event.bracket === "GF") {
                intro = event.note
                    ? `**${label} is starting!**\n${event.note}`
                    : `**The ${label} is set!** Winners Bracket champion vs Losers Bracket champion.`;
            } else if (event.bracket === "L") {
                intro = `**${label} is now ready!**`;
            } else {
                intro = `**${label} is starting!**`;
            }
            pages[0].description = `${intro}\n\n${pages[0].description}`;
            if (event.matches.some(m => m.status === "pending")) {
                pages[pages.length - 1].description += "\n\nHost: use `!match result <match_id> @winner` when a match finishes.";
            }
            await sendEmbedPages(message, pages);
        }
    }
    if (ended) {
        return removeTournamentRoles(message.guild, tournament);
    }
}

async function matchResult(message, args) {
    if (args.length < 2) {
        return replyEmbed(message, errorEmbed("Usage: `!match result <match_id> @winner`"));
    }
    const matchId = args[0].toUpperCase();
    const winnerId = getUserIdFromMention(args[1]);
    if (!winnerId) return replyEmbed(message, errorEmbed("Please mention the winning player."));
    const found = await findMatch(message.guild.id, matchId);
    if (!found) return replyEmbed(message, errorEmbed(`Match \`${matchId}\` not found in this server.`));
    const { tournament, match } = found;
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can report match results."));
    }
    if (tournament.status !== "active") {
        return replyEmbed(message, errorEmbed("This tournament is not currently active."));
    }
    const label = roundLabel(tournament, getBracket(match), match.round);
    if (!isMatchActive(tournament, match)) {
        return replyEmbed(message, errorEmbed(
            isDE(tournament)
                ? `This match belongs to **${label}**, which is no longer an active round.`
                : `This match belongs to Round ${match.round}.\n\nThe current round is Round ${tournament.currentRound}.`
        ));
    }
    if (match.status === "completed") {
        const winner = match.winner ? await formatUser(message.guild, match.winner) : "No winner";
        return replyEmbed(message, errorEmbed(`Match \`${matchId}\` already has a result.\n\nWinner: ${winner}`));
    }
    if (winnerId !== match.player1 && winnerId !== match.player2) {
        const winner = await formatUser(message.guild, winnerId);
        return replyEmbed(message, errorEmbed(`${winner} is not participating in match \`${matchId}\`.`));
    }
    if (tournament.disqualified?.includes(winnerId)) {
        return replyEmbed(message, errorEmbed("A disqualified participant cannot be declared the winner."));
    }
    match.winner = winnerId;
    match.status = "completed";
    match.resultType = "normal";
    match.completedAt = Date.now();
    await saveTournament(tournament);
    const winner = await formatUser(message.guild, winnerId);
    await replyEmbed(message, new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Match Result Recorded")
        .setDescription(`Match \`${matchId}\` has been completed.`)
        .addFields(
            { name: "Winner", value: winner, inline: false },
            { name: isDE(tournament) ? "Stage" : "Round", value: isDE(tournament) ? label : `${match.round}`, inline: true }
        )
        .setTimestamp()
    );
    const events = await advanceTournament(tournament);
    if (events.length === 0) return;
    return sendAdvanceMessage(message, tournament, events);
}

async function restartMatch(message, args) {
    if (!args[0]) return replyEmbed(message, errorEmbed("Usage: `!match restart <match_id>`"));
    const matchId = args[0].toUpperCase();
    const found = await findMatch(message.guild.id, matchId);
    if (!found) return replyEmbed(message, errorEmbed(`Match \`${matchId}\` not found in this server.`));
    const { tournament, match } = found;
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can restart a match."));
    }
    if (tournament.status !== "active") {
        return replyEmbed(message, errorEmbed("This tournament is not currently active."));
    }
    if (!isMatchActive(tournament, match)) {
        const label = roundLabel(tournament, getBracket(match), match.round);
        return replyEmbed(message, errorEmbed(
            isDE(tournament)
                ? `You can only restart matches from an active round.\n\nMatch \`${matchId}\` is from **${label}**, which is no longer active.`
                : `You can only restart matches from the current round.\n\n` +
                `Match \`${matchId}\` is from Round ${match.round}.\nCurrent round: Round ${tournament.currentRound}.`
        ));
    }
    if (match.status !== "completed") {
        return replyEmbed(message, errorEmbed(`Match \`${matchId}\` does not have a result to restart.`));
    }
    if (match.resultType === "bye") {
        return replyEmbed(message, errorEmbed("A BYE match cannot be restarted."));
    }
    if (match.resultType === "disqualification") {
        return replyEmbed(message, errorEmbed("A disqualification result cannot be restarted."));
    }
    if (isMatchLocked(tournament, match)) {
        return replyEmbed(message, errorEmbed(
            `Match \`${matchId}\` can no longer be restarted because later stages of the bracket already depend on its result.`
        ));
    }
    match.status = "pending";
    match.winner = null;
    match.resultType = null;
    match.completedAt = null;
    await saveTournament(tournament);
    const [player1, player2] = await formatUsers(message.guild, [match.player1, match.player2]);
    return replyEmbed(message, new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Match Restarted")
        .setDescription(`Match \`${matchId}\` has been reset.`)
        .addFields(
            { name: "Players", value: `${player1} vs ${player2}`, inline: false },
            { name: "Status", value: "Pending", inline: true }
        )
        .setTimestamp()
    );
}

async function matchDisqualify(message, args) {
    if (!args[0]) return replyEmbed(message, errorEmbed("Usage: `!match dq <match_id>`"));
    const matchId = args[0].toUpperCase();
    const found = await findMatch(message.guild.id, matchId);
    if (!found) return replyEmbed(message, errorEmbed(`Match \`${matchId}\` not found in this server.`));
    const { tournament, match } = found;
    if (tournament.hostId !== message.author.id) {
        return replyEmbed(message, errorEmbed("Only the tournament host can disqualify the players of a match."));
    }
    if (tournament.status !== "active") {
        return replyEmbed(message, errorEmbed("This tournament is not currently active."));
    }
    if (!isMatchActive(tournament, match)) {
        const label = roundLabel(tournament, getBracket(match), match.round);
        return replyEmbed(message, errorEmbed(
            isDE(tournament)
                ? `You can only disqualify the players of an active-round match.\n\nMatch \`${matchId}\` is from **${label}**, which is no longer active.`
                : `You can only disqualify the players of a current-round match.\n\n` +
                `Match \`${matchId}\` is from Round ${match.round}.\nCurrent round: Round ${tournament.currentRound}.`
        ));
    }
    if (match.status === "completed") {
        return replyEmbed(message, errorEmbed(`Match \`${matchId}\` already has a result and cannot be disqualified.`));
    }
    const dqIds = [match.player1, match.player2].filter(Boolean);
    const activeMatches = getActiveMatches(tournament);
    if (!isDE(tournament)) {
        const blockingMatches = activeMatches.filter(m =>
            m.id !== match.id && m.status === "completed" && dqIds.includes(m.winner)
        );
        if (blockingMatches.length > 0) {
            const blockingIds = blockingMatches.map(m => `\`${m.id}\``).join(", ");
            return replyEmbed(message, errorEmbed(
                `A player in this match already won ${blockingMatches.length > 1 ? "matches" : "match"} ${blockingIds} this round.\n\n` +
                "A completed current-round match cannot be changed by disqualification."
            ));
        }
    }
    const otherMatches = activeMatches.filter(m =>
        m.id !== match.id && m.status === "pending" && (dqIds.includes(m.player1) || dqIds.includes(m.player2))
    );
    const forfeits = [match, ...otherMatches].map(m => ({
        match: m,
        survivorId: [m.player1, m.player2].find(p => p && !dqIds.includes(p)) || null
    }));
    for (const { match: forfeited, survivorId } of forfeits) {
        forfeited.status = "completed";
        forfeited.winner = survivorId;
        forfeited.resultType = "disqualification";
        forfeited.completedAt = Date.now();
    }
    tournament.disqualified.push(...dqIds.filter(id => !tournament.disqualified.includes(id)));
    tournament.players = tournament.players.filter(p => !dqIds.includes(p));
    await saveTournament(tournament);
    for (const id of dqIds) {
        await removePlayerRole(message.guild, id);
    }
    const dqUsers = await formatUsers(message.guild, dqIds);
    const advancingLines = await Promise.all(
        forfeits
            .filter(f => f.survivorId)
            .map(async f => `${await formatUser(message.guild, f.survivorId)} automatically advances.`)
    );
    const advancingText = advancingLines.length > 0 ? `\n\n${advancingLines.join("\n")}` : "";
    await replyEmbed(message, new EmbedBuilder()
        .setColor(EMBED_COLOR)
        .setTitle("Match Disqualification")
        .setDescription(`Both players in match \`${matchId}\` have been disqualified from **${tournament.name}**. Neither player advances.${advancingText}`)
        .addFields(
            { name: "Players", value: dqUsers.join(" vs "), inline: false },
            { name: forfeits.length > 1 ? "Matches" : "Match", value: forfeits.map(f => `\`${f.match.id}\``).join(", "), inline: true }
        )
        .setTimestamp()
    );
    const events = await advanceTournament(tournament);
    if (events.length === 0) return;
    return sendAdvanceMessage(message, tournament, events);
}

function withGuildLock(guildId, task) {
    const previous = guildLocks.get(guildId) || Promise.resolve();
    const result = previous.then(task, task);
    guildLocks.set(guildId, result.catch(() => { }));
    return result;
}

function getXpAmount(member, boosts) {
    let number = Math.round(Math.random() * 30) + 20;
    let number1 = Math.round(Math.random() * 45) + 30;
    let number2 = Math.round(Math.random() * 60) + 40;
    let number3 = Math.round(Math.random() * 75) + 50;
    let number4 = Math.round(Math.random() * 90) + 60;
    let number5 = Math.round(Math.random() * 105) + 70;
    if (boosts == 1) {
        number = Math.round(Math.random() * 120) + 80;
        number1 = Math.round(Math.random() * 135) + 90;
        number2 = Math.round(Math.random() * 150) + 100;
        number3 = Math.round(Math.random() * 165) + 110;
        number4 = Math.round(Math.random() * 180) + 120;
        number5 = Math.round(Math.random() * 195) + 130;
    }
    if (member.roles.cache.has('705353616944267284')) return number5;
    if (member.roles.cache.has('586457992002666536')) return number4;
    if (member.roles.cache.has('648199869860806671')) return number3;
    if (member.roles.cache.has('813998590644191232')) return number3;
    if (member.roles.cache.has('698098009233293392')) return number2;
    if (member.roles.cache.has('698098130620514374')) return number2;
    if (member.roles.cache.has('698097735739637760')) return number1;
    return number;
}

async function processLevelUp(userId, guildId, guild) {
    const stats = await UserStats.findOne({ userId, guildId }).lean();
    if (!stats) return;
    let currentXP = stats.xp;
    let currentLevel = stats.level;
    let requiredXP = stats.nextXP;
    if (!(currentXP >= requiredXP || (currentXP < 0 && currentLevel > 0))) return;
    while (currentXP >= requiredXP) {
        currentXP -= requiredXP;
        currentLevel += 1;
        requiredXP += 1000;
    }
    while (currentXP < 0 && currentLevel > 0) {
        requiredXP -= 1000;
        currentLevel -= 1;
        currentXP += requiredXP;
    }
    await UserStats.updateOne(
        { userId, guildId },
        { $set: { level: currentLevel, xp: currentXP, nextXP: requiredXP } }
    );
    const channel = guild.channels.cache.get('502936933471748126');
    if (channel) {
        const member1 = await guild.members.fetch(userId).catch(() => null);
        const embed = new EmbedBuilder()
            .setDescription(`Congratulations ${member1}, you just levelled up to level ${currentLevel}! Keep going!`)
            .setColor("#9b5cff")
            .setTimestamp();
        channel.send({ embeds: [embed] });
    }
    const member = guild.members.cache.get(userId);
    if (member) {
        for (const { level: reqLevel, roleId } of LEVEL_ROLES) {
            const shouldHaveRole = currentLevel >= reqLevel;
            const hasRole = member.roles.cache.has(roleId);
            if (shouldHaveRole && !hasRole) {
                member.roles.add(roleId).catch(() => { });
            } else if (!shouldHaveRole && hasRole) {
                member.roles.remove(roleId).catch(() => { });
            }
        }
    }
}

function isEligible(state, member) {
    const isStage = state.channel?.type === ChannelType.GuildStageVoice;
    const isSuppressed = isStage && state.suppress;
    return (
        state.channel &&
        !EXCLUDED_VC_CHANNELS.has(state.channel.id) &&
        !member.user.bot &&
        !state.selfMute &&
        !state.selfDeaf &&
        !state.serverMute &&
        !state.serverDeaf &&
        !isSuppressed
    );
}

async function runXpTick() {
    const channelCounts = new Map();
    for (const { channelId } of activeVCUsers.values()) {
        channelCounts.set(channelId, (channelCounts.get(channelId) || 0) + 1);
    }
    const payouts = [...activeVCUsers.entries()].filter(
        ([, { channelId }]) => channelCounts.get(channelId) >= MIN_ELIGIBLE_USERS
    );
    for (const [userId, { guildId }] of payouts) {
        try {
            const guild = client.guilds.cache.get(guildId);
            if (!guild) continue;
            const member = guild.members.cache.get(userId) || await guild.members.fetch(userId);
            const boosts = await getXPBoost(guildId);
            const xpAmount = getXpAmount(member, boosts);
            await addXP(userId, guildId, xpAmount);
            await processLevelUp(userId, guildId, guild);
        } catch (err) {
            console.error(`VC XP error for ${userId}:`, err);
        }
    }
}

function startXpInterval() {
    if (xpInterval) return;
    xpInterval = setInterval(runXpTick, TICK_INTERVAL);
}

function stopXpInterval() {
    if (!xpInterval) return;
    clearInterval(xpInterval);
    xpInterval = null;
}

async function getBackgroundImage() {
    if (!cachedBackground) {
        cachedBackground = await loadImage(path.join(__dirname, 'level_background.jpg'));
    }
    return cachedBackground;
}

const app = express();
app.listen(9571, "0.0.0.0", () => {
    console.log("Webhook server running on port 9571");
});
app.post("/topgg", express.json(), async (req, res) => {
    const sig = req.headers["x-topgg-signature"];
    if (typeof sig !== "string") return res.sendStatus(401);
    const [t, v1] = sig.split(",").map(s => s.split("=")[1]);
    if (!t || !v1) return res.sendStatus(401);
    const expected = crypto
        .createHmac("sha256", TOPGG_WEBHOOK_SECRET)
        .update(`${t}.${JSON.stringify(req.body)}`)
        .digest("hex");
    if (expected !== v1) return res.sendStatus(401);
    const body = req.body;
    if (body.type === "vote.create") {
        const userId = body.data?.user?.platform_id;
        const guildId = "498898363350253569";
        if (!userId || !ALLOWED_OTHERS_GUILDS.has(guildId)) {
            return res.sendStatus(200);
        }
        try {
            const guild = client.guilds.cache.get(guildId);
            if (!guild) throw new Error(`Guild ${guildId} not in cache`);
            await addXP(userId, guildId, 250);
            await processLevelUp(userId, guildId, guild);
        } catch (err) {
            console.error(`Vote level up error for ${userId}:`, err);
        }
    }
    res.sendStatus(200);
});

client.on('clientReady', async () => {
    if (ALLOWED_OTHERS_GUILDS.has(INVITE_TRACK_GUILD_ID)) {
        try {
            const guild = client.guilds.cache.get(INVITE_TRACK_GUILD_ID) || await client.guilds.fetch(INVITE_TRACK_GUILD_ID);
            if (guild) {
                try {
                    const invites = await guild.invites.fetch();
                    guildInvites.set(guild.id, new Map(invites.map(inv => [inv.code, inv.uses])));
                } catch (err) {
                    console.error('Failed to cache invites on ready:', err.message);
                }
                const vanity = await guild.fetchVanityData().catch(() => null);
                if (vanity) guildVanityUses.set(guild.id, vanity.uses);
            }
        } catch (err) {
            console.error('Failed to fetch invite tracking guild on ready:', err.message);
        }
    }
    console.log('Bot is ready');
    client.user.setActivity(`Inside the AGG universe!`, { type: ActivityType.Playing });
});

client.on("messageCreate", async message => {
    if (message.author.bot || !message.guild || !message.content.startsWith(PREFIX)) return;
    const parts = message.content.slice(PREFIX.length).trim().split(/\s+/);
    const command = parts.shift()?.toLowerCase();
    if (command !== "tournament" && command !== "match") return;
    await withGuildLock(message.guild.id, async () => {
        try {
            if (command === "tournament") {
                if (!ALLOWED_TOURNEY_GUILDS.has(message.guild.id)) {
                    return message.channel.send({ content: "This server is not authorized to use this command." });
                }
                const subcommand = parts.shift()?.toLowerCase();
                if (!subcommand) {
                    return replyEmbed(message, new EmbedBuilder()
                        .setColor(EMBED_COLOR)
                        .setTitle("Tournament Commands")
                        .setDescription([
                            "`!tournament create <SE|DE> <max_players> <name>`",
                            "`!tournament register <tournament_id> <manual|td> [@player]` (attach profile screenshot)",
                            "`!tournament leave <tournament_id>`",
                            "`!tournament registrationClose <tournament_id>`",
                            "`!tournament start <tournament_id>`",
                            "`!tournament list`",
                            "`!tournament participants <tournament_id>`",
                            "`!tournament disqualify <tournament_id> @player`",
                            "`!tournament swap <tournament_id> @player1 @player2 [manual|td]`",
                            "`!tournament randomloser <tournament_id> [round]` (SE only)",
                            "`!tournament brackets <tournament_id>`",
                            "`!tournament mymatch <tournament_id>`",
                            "`!tournament history`",
                            "`!tournament ban @player`",
                            "`!tournament unban @player`",
                            "`!tournament cancel <tournament_id>`",
                            "`!tournament purge`"
                        ].join("\n"))
                        .setTimestamp()
                    );
                }
                switch (subcommand) {
                    case "create": return createTournament(message, parts);
                    case "register": return registerPlayer(message, parts);
                    case "leave": return leaveTournament(message, parts);
                    case "registrationclose": return closeRegistration(message, parts);
                    case "start": return startTournament(message, parts);
                    case "list": return listTournaments(message);
                    case "participants": return showParticipants(message, parts);
                    case "disqualify": return disqualifyPlayer(message, parts);
                    case "swap": return swapPlayer(message, parts);
                    case "randomloser": return randomLoser(message, parts);
                    case "brackets": return showBrackets(message, parts);
                    case "mymatch": return myMatch(message, parts);
                    case "history": return tournamentHistory(message);
                    case "ban": return banPlayer(message, parts);
                    case "unban": return unbanPlayer(message, parts);
                    case "cancel": return cancelTournament(message, parts);
                    case "purge": return purgeTournaments(message);
                    default: return replyEmbed(message, errorEmbed("Unknown tournament command."));
                }
            }
            if (command === "match") {
                if (!ALLOWED_TOURNEY_GUILDS.has(message.guild.id)) {
                    return message.channel.send({ content: "This server is not authorized to use this command." });
                }
                const subcommand = parts.shift()?.toLowerCase();
                if (!subcommand) {
                    return replyEmbed(message, new EmbedBuilder()
                        .setColor(EMBED_COLOR)
                        .setTitle("Match Commands")
                        .setDescription(["`!match result <match_id> @winner`", "`!match restart <match_id>`", "`!match dq <match_id>`"].join("\n"))
                        .setTimestamp()
                    );
                }
                switch (subcommand) {
                    case "result": return matchResult(message, parts);
                    case "restart": return restartMatch(message, parts);
                    case "dq": return matchDisqualify(message, parts);
                    default: return replyEmbed(message, errorEmbed("Unknown match command."));
                }
            }
        } catch (error) {
            console.error("Command error:", error);
            return replyEmbed(message, errorEmbed("An unexpected error occurred while processing the command."));
        }
    });
});

client.on("messageCreate", async (message) => {
    if (!message.inGuild()) return;
    if (message.author.bot) return;
    if (!message.member) return;
    if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) return;
    const TRAP_CHANNEL_ID = "1523244497268506714";
    const IMMUNE_ROLES = new Set([
        "498899750662438937",
        "530279836451864586",
        "838418584660213790",
        "498898597681561620",
        "499124594700189696",
        "633975146784227328"
    ]);
    if (message.channel.id !== TRAP_CHANNEL_ID) return;
    if (message.member.roles.cache.some(role => IMMUNE_ROLES.has(role.id))) {
        return;
    }
    if (!message.member.kickable) {
        console.log(`Couldn't kick ${message.author.tag}.`);
        return;
    }
    try {
        await message.author.send(
            `You triggered the autokick system in **${message.guild.name}** by sending a message in **do-not-type** channel.\nYour account will now be automatically kicked.`
        );
    } catch (err) { console.error(`Failed to DM ${message.author.tag}:`, err); }
    await message.delete().catch(() => { });
    try {
        await message.member.kick("[AUTOKICK] - Sending messages in do-not-type channel.");
    } catch (err) {
        console.error(`Failed to kick ${message.author.tag}:`, err);
    }
});

client.on("messageCreate", async message => {
    if (message.author.bot) return;
    if (!message.guild) return;
    if (message.content === "<@784671168673873952>" || message.content === "<@!784671168673873952>") {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id) && !ALLOWED_TOURNEY_GUILDS.has(message.guild.id)) return;
        return message.channel.send('I am here!');
    } else if (message.content.startsWith("!eval")) {
        let owners = ["504635146553524234"];
        if (!owners.includes(message.author.id)) return;
        const args = message.content.split(" ").slice(1);
        const clean = text => {
            if (typeof (text) === "string")
                return text.replace(/`/g, "`" + String.fromCharCode(8203)).replace(/@/g, "@" + String.fromCharCode(8203));
            else
                return text;
        };
        const truncate = text => text.length > 3900 ? `${text.slice(0, 3900)}\n... (truncated)` : text;
        try {
            const code = args.join(" ");
            let evaled = eval(code);
            if (evaled && typeof evaled.then === "function") evaled = await evaled;
            if (typeof evaled !== "string")
                evaled = require("util").inspect(evaled);
            await message.channel.send({ content: `\`\`\`xl\n${truncate(clean(evaled))}\n\`\`\`` });
        } catch (err) {
            await message.channel.send(`\`ERROR\` \`\`\`xl\n${truncate(clean(String(err)))}\n\`\`\``).catch(() => { });
        }
    } else if (message.content == '!trialsinfo') {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (message.guild.id === "498898363350253569" &&
            (message.member.roles.cache.has('498898597681561620') ||
                message.member.roles.cache.has('530279836451864586') ||
                message.member.roles.cache.has('498899750662438937'))) {
            const embed = new EmbedBuilder()
                .setTitle('Trial Mod Guidelines')
                .setColor('#9b5cff')
                .setFooter({ text: 'Failing to follow these guidelines may result in a direct demotion' })
                .setDescription(`- 2k messages weekly. \n- Non toxic. \n- Friendly behaviour with everyone. \n- Must know MOD command uses or experience. [Even if you dont have exp as long as you are willing to work and learn them its all good] \n- Read rules and info. \n- Must do the task given by your seniors.`);
            message.channel.send({ embeds: [embed] });
        }
    } else if (message.content == '!eventmanagersinfo') {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (message.guild.id === "498898363350253569" &&
            (message.member.roles.cache.has('498898597681561620') ||
                message.member.roles.cache.has('530279836451864586') ||
                message.member.roles.cache.has('498899750662438937'))) {
            const embed = new EmbedBuilder()
                .setTitle('Event Managers Guidelines')
                .setColor('#9b5cff')
                .setFooter({ text: 'Failing to follow these guidelines may result in a direct demotion' })
                .setDescription(`- 1k messages weekly. \n- 1 event weekly [can host alone or with the help of others in staff or event managers which are present, also complete the event within the week]. \n- Update <#513975623048364032> channel accordingly.`);
            message.channel.send({ embeds: [embed] });
        }
    } else if (message.content == '!modinfo') {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (message.guild.id === "498898363350253569" &&
            (message.member.roles.cache.has('498898597681561620') ||
                message.member.roles.cache.has('530279836451864586') ||
                message.member.roles.cache.has('498899750662438937'))) {
            const embed = new EmbedBuilder()
                .setTitle('Mod Guidelines')
                .setColor('#9b5cff')
                .setFooter({ text: 'Failing to follow these guidelines may result in a direct demotion' })
                .setDescription(`- 2k messages weekly. \n- Moderation without partiality. \n- Don't fight with fellow staff members over moderation issues outside staff channels. \n- Don't be toxic with people u don't know personally. \n- Change the nickname which ain't pingable or are in other languages or fonts. \n- Read staff channels on a regular basis. \n- If you have to go inactive due to some days, go by telling your seniors and the amount of time for which you will be inactive. \n \nNOTE :- You work is not only to moderate but also to make chat active, non-toxic, friendly and social.`);
            message.channel.send({ embeds: [embed] });
        }
    } else if (message.content == '!gamingmanagersinfo') {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (message.guild.id === "498898363350253569" &&
            (message.member.roles.cache.has('498898597681561620') ||
                message.member.roles.cache.has('530279836451864586') ||
                message.member.roles.cache.has('498899750662438937'))) {
            const embed = new EmbedBuilder()
                .setTitle('Gaming Managers Guidelines')
                .setColor('#9b5cff')
                .setFooter({ text: 'Failing to follow these guidelines may result in a direct demotion' })
                .setDescription(`- 1k messages weekly. \n- You can stream the games or host game related events yourself or with the help of event managers. \n- Update <#590141817031491584> channel.`);
            message.channel.send({ embeds: [embed] });
        }
    } else if (message.content.startsWith('!level') || message.content.startsWith('!rank')) {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        let user = message.mentions.users.first() || message.author;
        const [stats, leaderboard, bg, av] = await Promise.all([
            UserStats.findOne({ userId: user.id, guildId: message.guild.id }).lean(),
            getLeaderboard(message.guild.id),
            getBackgroundImage(),
            loadImage(user.displayAvatarURL({ extension: 'png', forceStatic: true, size: 256 })),
        ]);
        let level = stats?.level ?? 0;
        let XP = stats?.xp ?? 0;
        let nextXP = stats?.nextXP ?? 1000;
        const rankIndex = leaderboard.findIndex(entry => entry.userId === user.id);
        const rank = rankIndex === -1 ? 'N/A' : `#${rankIndex + 1}`;
        const progress = Math.max(0, Math.min(1, XP / nextXP));
        const canvas = createCanvas(1000, 300);
        const ctx = canvas.getContext('2d');
        function roundRectPath(ctx, x, y, w, h, r) {
            ctx.beginPath();
            ctx.moveTo(x + r, y);
            ctx.arcTo(x + w, y, x + w, y + h, r);
            ctx.arcTo(x + w, y + h, x, y + h, r);
            ctx.arcTo(x, y + h, x, y, r);
            ctx.arcTo(x, y, x + w, y, r);
            ctx.closePath();
        }
        roundRectPath(ctx, 0, 0, canvas.width, canvas.height, 24);
        ctx.clip();
        ctx.drawImage(bg, 0, 0, canvas.width, canvas.height);
        const overlay = ctx.createLinearGradient(0, 0, canvas.width, 0);
        overlay.addColorStop(0, "rgba(10,10,20,0.75)");
        overlay.addColorStop(0.55, "rgba(10,10,20,0.45)");
        overlay.addColorStop(1, "rgba(10,10,20,0.65)");
        ctx.fillStyle = overlay;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        const accentStart = "#8b5cf6";
        const accentEnd = "#3b82f6";
        ctx.save();
        ctx.shadowColor = accentStart;
        ctx.shadowBlur = 16;
        const ringGradient = ctx.createLinearGradient(10, 10, 230, 230);
        ringGradient.addColorStop(0, accentStart);
        ringGradient.addColorStop(1, accentEnd);
        ctx.beginPath();
        ctx.arc(120, 120, 108, 0, 2 * Math.PI);
        ctx.lineWidth = 6;
        ctx.strokeStyle = ringGradient;
        ctx.stroke();
        ctx.restore();
        ctx.save();
        ctx.beginPath();
        ctx.arc(120, 120, 100, 0, 2 * Math.PI);
        ctx.closePath();
        ctx.clip();
        ctx.drawImage(av, 20, 20, 200, 200);
        ctx.restore();
        ctx.save();
        ctx.shadowColor = "rgba(0,0,0,0.6)";
        ctx.shadowBlur = 6;
        ctx.font = "bold 34px Sans";
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.fillText(user.username, 120, 265, 210);
        ctx.restore();
        function drawStat(label, value, x) {
            ctx.font = "bold 18px Sans";
            ctx.fillStyle = "rgba(255,255,255,0.65)";
            ctx.textAlign = "left";
            ctx.fillText(label.toUpperCase(), x, 45);
            ctx.font = "bold 42px Sans";
            ctx.fillStyle = "#ffffff";
            ctx.fillText(value, x, 88);
        }
        drawStat("Rank", rank, 640);
        drawStat("Level", level, 830);
        const barX = 300, barY = 190, barWidth = 640, barHeight = 28, barRadius = 14;
        roundRectPath(ctx, barX, barY, barWidth, barHeight, barRadius);
        ctx.fillStyle = "rgba(139,92,246,0.12)";
        ctx.fill();
        const fillWidth = Math.max(barHeight, barWidth * progress);
        ctx.save();
        ctx.shadowColor = accentEnd;
        ctx.shadowBlur = 12;
        roundRectPath(ctx, barX, barY, fillWidth, barHeight, barRadius);
        const barGradient = ctx.createLinearGradient(barX, 0, barX + barWidth, 0);
        barGradient.addColorStop(0, accentStart);
        barGradient.addColorStop(1, accentEnd);
        ctx.fillStyle = barGradient;
        ctx.fill();
        ctx.restore();
        ctx.font = "bold 20px Sans";
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "right";
        ctx.fillText(`${XP} / ${nextXP} XP`, barX + barWidth, barY - 12);
        ctx.textAlign = "left";
        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.fillText(`${(progress * 100).toFixed(0)}%`, barX, barY - 12);
        const attachment = new AttachmentBuilder(canvas.toBuffer(), { name: 'level.png' });
        message.channel.send({ files: [attachment] });
    } else if (message.content.startsWith("!addXP")) {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        const prefix = '!';
        if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return;
        const user = message.mentions.users.first();
        if (!user) return message.channel.send("Invalid User");
        const args = message.content.slice(prefix.length).trim().split(' ');
        if (!args[2]) return message.channel.send('Invalid XP amount.');
        if (isNaN(args[2])) return message.channel.send("Invalid XP amount.");
        if (args[2] <= 0) return message.channel.send("Invalid XP amount.");
        const userId = user.id;
        const guildId = message.guild.id;
        await addXP(userId, guildId, parseInt(args[2]));
        await processLevelUp(userId, guildId, message.guild);
        message.channel.send(`Gave ${args[2]}XP to ${user.username}.`);
    } else if (message.content.startsWith("!removeXP")) {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        const prefix = '!';
        if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return;
        const user = message.mentions.users.first();
        if (!user) return message.channel.send("Invalid User");
        const args = message.content.slice(prefix.length).trim().split(' ');
        if (!args[2]) return message.channel.send('Invalid XP amount.');
        if (isNaN(args[2])) return message.channel.send("Invalid XP amount.");
        if (args[2] <= 0) return message.channel.send("Invalid XP amount.");
        const userId = user.id;
        const guildId = message.guild.id;
        await addXP(userId, guildId, -parseInt(args[2]));
        await processLevelUp(userId, guildId, message.guild);
        message.channel.send(`Removed ${args[2]}XP from ${user.username}.`);
    } else if (message.content.startsWith("!reset")) {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return;
        const user = message.mentions.users.first();
        if (!user) return message.channel.send("Invalid User");
        await UserStats.deleteOne({ userId: user.id, guildId: message.guild.id });
        message.channel.send(`Resetted ${user.username}.`);
    } else if (message.content == "!enable-boost") {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return;
        await setXPBoost(message.guild.id, true);
        message.channel.send("Successfully enabled 3x boost.");
    } else if (message.content == "!disable-boost") {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return;
        await setXPBoost(message.guild.id, false);
        message.channel.send("Successfully disabled 3x boost.");
    } else if (message.content == "!enable-ping") {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return;
        await setGhostPing(message.guild.id, true);
        message.channel.send("Successfully enabled event channel ghost ping.");
    } else if (message.content == "!disable-ping") {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return;
        await setGhostPing(message.guild.id, false);
        message.channel.send("Successfully disabled event channel ghost ping.");
    } else if (message.content == '!leaderboard' || message.content == '!lb') {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        const leaderboard = await getLeaderboard(message.guild.id);
        if (leaderboard.length === 0)
            return message.channel.send('No leaderboard data yet!');
        const USERS_PER_PAGE = 15;
        const totalPages = Math.ceil(leaderboard.length / USERS_PER_PAGE);
        let currentPage = 0;
        async function buildLeaderboardEmbed(page) {
            const start = page * USERS_PER_PAGE;
            const end = start + USERS_PER_PAGE;
            const pageEntries = leaderboard.slice(start, end);
            let description = '';
            for (let i = 0; i < pageEntries.length; i++) {
                const { userId, xp, level } = pageEntries[i];
                const globalIndex = start + i;
                const prefix = `**#${globalIndex + 1}**`;
                let member;
                try {
                    member = await message.guild.members.fetch(userId);
                } catch {
                    member = null;
                }
                const displayName = member ? member.user.username : `Unknown (${userId})`;
                description += `${prefix} **${displayName}** - Level ${level} | ${xp} XP\n`;
            }
            return new EmbedBuilder()
                .setTitle(`${message.guild.name} Leaderboard`)
                .setColor('#9b5cff')
                .setDescription(description)
                .setFooter({ text: `Page ${page + 1} of ${totalPages} • ${leaderboard.length} total users • React ⏮ ◀ ▶ ⏭ to navigate` })
                .setTimestamp();
        }
        const initialEmbed = await buildLeaderboardEmbed(0);
        const lbMessage = await message.channel.send({ embeds: [initialEmbed] });
        if (totalPages > 1) {
            await lbMessage.react('⏮');
            await lbMessage.react('◀');
            await lbMessage.react('▶');
            await lbMessage.react('⏭');
        }
        const filter = (reaction, user) =>
            ['⏮', '◀', '▶', '⏭'].includes(reaction.emoji.name) && user.id === message.author.id;
        const collector = lbMessage.createReactionCollector({ filter, time: 120000 });
        collector.on('collect', async (reaction, user) => {
            await reaction.users.remove(user.id).catch(() => { });
            if (reaction.emoji.name === '⏮') currentPage = 0;
            else if (reaction.emoji.name === '◀') currentPage = Math.max(0, currentPage - 1);
            else if (reaction.emoji.name === '▶') currentPage = Math.min(totalPages - 1, currentPage + 1);
            else if (reaction.emoji.name === '⏭') currentPage = totalPages - 1;
            const newEmbed = await buildLeaderboardEmbed(currentPage);
            await lbMessage.edit({ embeds: [newEmbed] });
        });
        collector.on('end', async () => {
            await lbMessage.reactions.removeAll().catch(() => { });
        });
    } else if (message.content === '!cleanupleaderboard') {
        if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) {
            return message.channel.send({ content: "This server is not authorized to use this command." });
        }
        if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) return;
        const leaderboard = await getLeaderboard(message.guild.id);
        if (leaderboard.length === 0)
            return message.channel.send('No leaderboard data to clean up!');
        let msg = await message.channel.send("Leaderboard cleaning in progress..... This will take some time, please wait....")
        const allMembers = await message.guild.members.fetch();
        const staleIds = leaderboard
            .filter(entry => !allMembers.has(entry.userId))
            .map(entry => entry.userId);
        if (staleIds.length > 0) {
            await UserStats.deleteMany({ guildId: message.guild.id, userId: { $in: staleIds } });
        }
        await msg.edit(`Cleanup complete! Removed **${staleIds.length}** users from the leaderboard!`)
    }
    else {
        return;
    }
});

client.on('messageCreate', async message => {
    if (!message.guild) return;
    if (!ALLOWED_OTHERS_GUILDS.has(message.guild.id)) return;
    if (message.author.bot) return;
    const excludedChannels = ["499533661771792406", "503614955472420878", "540467584126943243",
        "498911483531624467", "525607058121162762", "502052026486751233"];
    const userId = message.author.id;
    const guildId = message.guild.id;
    if (!excludedChannels.includes(message.channel.id)) {
        const timeout = 60000;
        const stats = await UserStats.findOne({ userId, guildId }).lean();
        const onCooldown = stats?.lastMessageXPAt != null && (Date.now() - stats.lastMessageXPAt) < timeout;
        if (!onCooldown) {
            await UserStats.updateOne(
                { userId, guildId },
                { $set: { lastMessageXPAt: Date.now() }, $setOnInsert: { xp: 0, level: 0, nextXP: 1000 } },
                { upsert: true }
            );
            const boosts = await getXPBoost(guildId);
            const member = await message.guild.members.fetch(userId);
            const xpAmount = getXpAmount(member, boosts);
            await addXP(userId, guildId, xpAmount);
            await processLevelUp(userId, guildId, message.guild);
        }
    }
});

client.on("voiceStateUpdate", (oldState, newState) => {
    if (!ALLOWED_OTHERS_GUILDS.has(newState.guild.id)) return;
    const member = newState.member || oldState.member;
    if (!member) return;
    if (isEligible(newState, member)) {
        activeVCUsers.set(member.id, {
            guildId: newState.guild.id,
            channelId: newState.channel.id,
        });
    } else {
        activeVCUsers.delete(member.id);
    }
    if (activeVCUsers.size > 0) {
        startXpInterval();
    } else {
        stopXpInterval();
    }
});

client.on('inviteCreate', invite => {
    if (!ALLOWED_OTHERS_GUILDS.has(invite.guild.id)) return;
    if (invite.guild.id !== INVITE_TRACK_GUILD_ID) return;
    const invites = guildInvites.get(invite.guild.id) || new Map();
    invites.set(invite.code, invite.uses);
    guildInvites.set(invite.guild.id, invites);
});

client.on('inviteDelete', invite => {
    if (!ALLOWED_OTHERS_GUILDS.has(invite.guild.id)) return;
    if (invite.guild.id !== INVITE_TRACK_GUILD_ID) return;
    const invites = guildInvites.get(invite.guild.id);
    if (invites) invites.delete(invite.code);
});

client.on('guildMemberAdd', async member => {
    if (!ALLOWED_OTHERS_GUILDS.has(member.guild.id)) return;
    if (member.guild.id === TARGET_GUILD_ID) {
        const usernameLower = member.user.username.toLowerCase();
        const hasNoKeyboardChars = !KEYBOARD_CHARS_REGEX.test(member.user.username);
        const hasBannedWord = BANNED_WORDS.some(word => usernameLower.includes(word));
        if (hasNoKeyboardChars || hasBannedWord) {
            try {
                await member.setNickname('Moderated Nickname');
            } catch (err) {
                console.error(`Failed to moderate nickname for ${member.id}:`, err.message);
            }
        }
    }
    const channel = member.guild.channels.cache.get(WELCOME_CHANNEL_ID);
    if (channel) {
        channel.send(
            `Welcome <@${member.id}> to **${member.guild.name}!**`
        );
    } else {
        console.error(`Welcome channel ${WELCOME_CHANNEL_ID} not found in guild ${member.guild.id}`);
    }
    try {
        await member.send(
            `Welcome to Anime Gaming Galaxy. Please visit <#623176341830762526> to verify yourself and get access to the server.`
        );
    } catch (err) { console.error(`Failed to DM welcome message to ${member.tag}:`, err); }
    const pingStatus = await getGhostPing(member.guild.id);
    if (pingStatus == 1) {
        const eventchannel = member.guild.channels.cache.get("510673955560882226");
        if (eventchannel) {
            let msg = await eventchannel.send(
                `<@${member.id}>`
            );
            await msg.delete();
        } else {
            console.error(`Event channel not found`);
        }
    }
    if (member.guild.id === INVITE_TRACK_GUILD_ID) {
        try {
            const cachedInvites = guildInvites.get(member.guild.id) || new Map();
            const newInvites = await member.guild.invites.fetch();
            const usedInvite = newInvites.find(inv => {
                const cachedUses = cachedInvites.get(inv.code) || 0;
                return inv.uses > cachedUses;
            });
            guildInvites.set(member.guild.id, new Map(newInvites.map(inv => [inv.code, inv.uses])));
            let usedVanity = null;
            if (!usedInvite) {
                const vanity = await member.guild.fetchVanityData().catch(() => null);
                if (vanity) {
                    const cachedVanityUses = guildVanityUses.get(member.guild.id) ?? vanity.uses;
                    if (vanity.uses > cachedVanityUses) usedVanity = vanity;
                    guildVanityUses.set(member.guild.id, vanity.uses);
                }
            }
            const logChannel = member.guild.channels.cache.get(INVITE_LOG_CHANNEL_ID);
            if (logChannel) {
                let description;
                if (usedInvite && usedInvite.inviter) {
                    description = `\`${member.user.tag}\` (\`${member.id}\`) joined the server using **${usedInvite.code}**, which was created by \`${usedInvite.inviter.tag}\` (\`${usedInvite.inviter.id}\`). This invite has **${usedInvite.uses}** uses.`;
                } else if (usedVanity) {
                    description = `\`${member.user.tag}\` (\`${member.id}\`) joined the server using the vanity URL **${usedVanity.code}**. The vanity URL has **${usedVanity.uses}** uses.`;
                } else {
                    description = `\`${member.user.tag}\` (\`${member.id}\`) joined the server, but the invite used could not be determined.`;
                }
                const embed = new EmbedBuilder()
                    .setTitle('Animaxia Invite Logging')
                    .setDescription(description)
                    .setColor("#9b5cff")
                    .setTimestamp();
                logChannel.send({ embeds: [embed] });
            } else {
                console.error(`Invite log channel ${INVITE_LOG_CHANNEL_ID} not found in guild ${member.guild.id}`);
            }
        } catch (err) {
            console.error(`Failed to track invite for ${member.id}:`, err.message);
        }
    }
});

client.on('guildMemberRemove', async member => {
    if (!ALLOWED_OTHERS_GUILDS.has(member.guild.id)) return;
    await UserStats.deleteOne({ userId: member.id, guildId: member.guild.id });
});

(async () => {
    if (!DISCORD_TOKEN || !MONGODB_URI || !TOPGG_WEBHOOK_SECRET) {
        throw new Error("Missing environment variables. Set DISCORD_TOKEN, MONGODB_URI and TOPGG_WEBHOOK_SECRET.");
    }
    await mongoose.connect(MONGODB_URI);
    console.log("Connected to MongoDB.");

    await client.login(DISCORD_TOKEN);
})().catch(error => {
    console.error("Startup failed:", error);
    process.exit(1);
});
