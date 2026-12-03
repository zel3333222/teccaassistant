require("dotenv").config({ path: require("path").join(__dirname, ".env") });

const initializeTicketSystem = require("./ticket-system");

const {
    AuditLogEvent,
    ChannelType,
    Client,
    EmbedBuilder,
    GatewayIntentBits,
    PermissionFlagsBits
} = require("discord.js");

const TOKEN = process.env.DISCORD_TOKEN;
const PREFIX = "!";
const AUDIT_LOG_CATEGORY_ID = "1565610337875791882";
const AUDIT_LOG_POLL_MS = 8000;
const DEFAULT_MEMBER_ROLE_ID = "1545685236334207107";

if (!TOKEN) {
    throw new Error("DISCORD_TOKEN is missing. Add it to the .env file before starting the bot.");
}

const AUDIT_LOG_CHANNEL_SPECS = [
    { name: "guild-update", events: [AuditLogEvent.GuildUpdate] },
    { name: "channel-create", events: [AuditLogEvent.ChannelCreate] },
    { name: "channel-update", events: [AuditLogEvent.ChannelUpdate] },
    { name: "channel-delete", events: [AuditLogEvent.ChannelDelete] },
    { name: "permission-overwrites", events: [AuditLogEvent.ChannelOverwriteCreate, AuditLogEvent.ChannelOverwriteUpdate, AuditLogEvent.ChannelOverwriteDelete] },
    { name: "member-kick", events: [AuditLogEvent.MemberKick] },
    { name: "member-prune", events: [AuditLogEvent.MemberPrune] },
    { name: "member-ban", events: [AuditLogEvent.MemberBanAdd] },
    { name: "member-unban", events: [AuditLogEvent.MemberBanRemove] },
    { name: "member-update", events: [AuditLogEvent.MemberUpdate] },
    { name: "member-role-update", events: [AuditLogEvent.MemberRoleUpdate] },
    { name: "member-move", events: [AuditLogEvent.MemberMove] },
    { name: "member-disconnect", events: [AuditLogEvent.MemberDisconnect] },
    { name: "bot-add", events: [AuditLogEvent.BotAdd] },
    { name: "role-create", events: [AuditLogEvent.RoleCreate] },
    { name: "role-update", events: [AuditLogEvent.RoleUpdate] },
    { name: "role-delete", events: [AuditLogEvent.RoleDelete] },
    { name: "invite-create", events: [AuditLogEvent.InviteCreate] },
    { name: "invite-update", events: [AuditLogEvent.InviteUpdate] },
    { name: "invite-delete", events: [AuditLogEvent.InviteDelete] },
    { name: "webhook-create", events: [AuditLogEvent.WebhookCreate] },
    { name: "webhook-update", events: [AuditLogEvent.WebhookUpdate] },
    { name: "webhook-delete", events: [AuditLogEvent.WebhookDelete] },
    { name: "emoji-create", events: [AuditLogEvent.EmojiCreate] },
    { name: "emoji-update", events: [AuditLogEvent.EmojiUpdate] },
    { name: "emoji-delete", events: [AuditLogEvent.EmojiDelete] },
    { name: "message-delete", events: [AuditLogEvent.MessageDelete] },
    { name: "message-bulk-delete", events: [AuditLogEvent.MessageBulkDelete] },
    { name: "message-pin", events: [AuditLogEvent.MessagePin] },
    { name: "message-unpin", events: [AuditLogEvent.MessageUnpin] },
    { name: "integrations", events: [AuditLogEvent.IntegrationCreate, AuditLogEvent.IntegrationUpdate, AuditLogEvent.IntegrationDelete] },
    { name: "stage-instances", events: [AuditLogEvent.StageInstanceCreate, AuditLogEvent.StageInstanceUpdate, AuditLogEvent.StageInstanceDelete] },
    { name: "stickers", events: [AuditLogEvent.StickerCreate, AuditLogEvent.StickerUpdate, AuditLogEvent.StickerDelete] },
    { name: "scheduled-events", events: [AuditLogEvent.GuildScheduledEventCreate, AuditLogEvent.GuildScheduledEventUpdate, AuditLogEvent.GuildScheduledEventDelete] },
    { name: "thread-create", events: [AuditLogEvent.ThreadCreate] },
    { name: "thread-update", events: [AuditLogEvent.ThreadUpdate] },
    { name: "thread-delete", events: [AuditLogEvent.ThreadDelete] },
    { name: "app-command-permissions", events: [AuditLogEvent.ApplicationCommandPermissionUpdate] },
    { name: "soundboard", events: [AuditLogEvent.SoundboardSoundCreate, AuditLogEvent.SoundboardSoundUpdate, AuditLogEvent.SoundboardSoundDelete] },
    { name: "automod-rules", events: [AuditLogEvent.AutoModerationRuleCreate, AuditLogEvent.AutoModerationRuleUpdate, AuditLogEvent.AutoModerationRuleDelete] },
    { name: "automod-block-message", events: [AuditLogEvent.AutoModerationBlockMessage] },
    { name: "automod-flag-to-channel", events: [AuditLogEvent.AutoModerationFlagToChannel] },
    { name: "automod-timeout", events: [AuditLogEvent.AutoModerationUserCommunicationDisabled] },
    { name: "automod-quarantine", events: [AuditLogEvent.AutoModerationQuarantineUser] },
    { name: "creator-monetization", events: [AuditLogEvent.CreatorMonetizationRequestCreated, AuditLogEvent.CreatorMonetizationTermsAccepted] },
    { name: "onboarding", events: [AuditLogEvent.OnboardingPromptCreate, AuditLogEvent.OnboardingPromptUpdate, AuditLogEvent.OnboardingPromptDelete, AuditLogEvent.OnboardingCreate, AuditLogEvent.OnboardingUpdate] },
    { name: "home-settings", events: [AuditLogEvent.HomeSettingsCreate, AuditLogEvent.HomeSettingsUpdate] },
    { name: "voice-status", events: [AuditLogEvent.VoiceChannelStatusCreate, AuditLogEvent.VoiceChannelStatusDelete] }
];

const AUDIT_EVENT_NAMES = Object.fromEntries(
    Object.entries(AuditLogEvent)
        .filter(([, value]) => typeof value === "number")
        .map(([name, value]) => [value, name])
);

const LOG_CHANNEL_NAMES = new Set(AUDIT_LOG_CHANNEL_SPECS.map(spec => spec.name));
const auditLogChannelsByGuild = new Map();
const auditLogSetupLocks = new Map();
const processedAuditEntries = new Map();
const auditLogPollStarted = new Set();

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent,
        GatewayIntentBits.GuildModeration,
        GatewayIntentBits.GuildMembers
    ]
});

initializeTicketSystem(client);

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const CHANGE_KEY_LABELS = {
    $add: "Added",
    $remove: "Removed",
    name: "Name",
    nick: "Nickname",
    color: "Color",
    hoist: "Displayed separately",
    mentionable: "Mentionable",
    permissions: "Permissions",
    allow: "Allowed permissions",
    deny: "Denied permissions",
    deaf: "Server deafened",
    mute: "Server muted",
    communication_disabled_until: "Timeout until",
    topic: "Topic",
    nsfw: "Age restricted",
    bitrate: "Bitrate",
    user_limit: "User limit",
    rate_limit_per_user: "Slowmode",
    position: "Position",
    type: "Type",
    vanity_url_code: "Vanity URL",
    verification_level: "Verification level",
    explicit_content_filter: "Explicit content filter",
    default_message_notifications: "Default notifications",
    mfa_level: "MFA level",
    owner_id: "Owner",
    afk_channel_id: "AFK channel",
    afk_timeout: "AFK timeout",
    system_channel_id: "System channel",
    rules_channel_id: "Rules channel",
    public_updates_channel_id: "Public updates channel",
    preferred_locale: "Locale",
    description: "Description",
    icon_hash: "Icon",
    splash_hash: "Splash",
    banner_hash: "Banner",
    code: "Invite code",
    channel_id: "Channel",
    inviter_id: "Inviter",
    max_uses: "Max uses",
    uses: "Uses",
    max_age: "Expires after",
    temporary: "Temporary",
    enable_emoticons: "Enable emoticons",
    expire_behavior: "Expire behavior",
    expire_grace_period: "Expire grace period"
};

const EXTRA_KEY_LABELS = {
    channel: "Channel",
    channelId: "Channel",
    count: "Count",
    deleteMemberDays: "Inactive days",
    membersRemoved: "Members removed",
    messageId: "Message ID",
    roleName: "Role",
    type: "Overwrite type",
    autoModerationRuleName: "Automod rule",
    autoModerationRuleTriggerType: "Trigger type"
};

const ACTION_STYLES = {
    Create: { color: 0x57f287, emoji: "🟢" },
    Update: { color: 0xfee75c, emoji: "🟡" },
    Delete: { color: 0xed4245, emoji: "🔴" },
    All: { color: 0x5865f2, emoji: "🔵" }
};

const SPECIAL_ACTION_COLORS = {
    [AuditLogEvent.MemberBanAdd]: 0x992d22,
    [AuditLogEvent.MemberBanRemove]: 0x57f287,
    [AuditLogEvent.MemberKick]: 0xe67e22,
    [AuditLogEvent.MemberPrune]: 0xe67e22,
    [AuditLogEvent.MemberDisconnect]: 0xe67e22,
    [AuditLogEvent.AutoModerationBlockMessage]: 0xed4245,
    [AuditLogEvent.AutoModerationUserCommunicationDisabled]: 0xe67e22,
    [AuditLogEvent.AutoModerationQuarantineUser]: 0x992d22
};

const truncate = (value, max = 1024) => {
    const text = String(value ?? "");
    return text.length > max ? `${text.slice(0, max - 3)}...` : text;
};

const titleCase = value => String(value ?? "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, letter => letter.toUpperCase())
    .trim();

const formatInlineCode = value => {
    const text = String(value ?? "").replace(/`/g, "'");
    if (!text) return "`None`";
    return text.length > 200 ? `\`${text.slice(0, 197)}...\`` : `\`${text}\``;
};

const formatValue = value => {
    if (value === null || value === undefined || value === "") return "None";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (typeof value === "number" || typeof value === "bigint") return String(value);
    if (typeof value === "string") {
        if (/^\d{17,20}$/.test(value)) return `\`${value}\``;
        if (/^\d{4}-\d{2}-\d{2}T/.test(value)) {
            const unix = Math.floor(new Date(value).getTime() / 1000);
            if (Number.isFinite(unix)) return `<t:${unix}:F>`;
        }
        return value;
    }
    if (Array.isArray(value)) {
        if (!value.length) return "None";
        return value.map(item => {
            if (item && typeof item === "object" && item.id) {
                const name = item.name ? ` ${item.name}` : "";
                return `\`${item.id}\`${name}`;
            }
            return formatValue(item);
        }).join(", ");
    }
    if (typeof value === "object") {
        if (value.id && (value.name || value.tag || value.username)) {
            return `${value.tag ?? value.username ?? value.name} (\`${value.id}\`)`;
        }
        if (value.id) return `\`${value.id}\``;
        try {
            return JSON.stringify(value);
        } catch {
            return String(value);
        }
    }
    return String(value);
};

const mentionUser = user => {
    if (!user?.id) return "Unknown";
    const tag = user.tag ?? user.username;
    return tag ? `<@${user.id}> \`${tag}\`` : `<@${user.id}>`;
};

const formatTarget = entry => {
    const target = entry.target;
    const targetId = entry.targetId ?? target?.id;
    const targetType = String(entry.targetType ?? "").toLowerCase();

    if (targetType.includes("channel") || targetType.includes("thread")) {
        return targetId ? `<#${targetId}>` : "Unknown channel";
    }
    if (targetType.includes("role")) {
        return targetId ? `<@&${targetId}>` : "Unknown role";
    }
    if (targetType.includes("user") || typeof target?.tag === "string" || typeof target?.username === "string") {
        return mentionUser(target ?? { id: targetId });
    }
    if (typeof target?.code === "string") {
        return `Invite \`${target.code}\``;
    }
    if (typeof target?.name === "string") {
        return targetId ? `**${target.name}** \`${targetId}\`` : `**${target.name}**`;
    }
    if (targetId) return `\`${targetId}\``;
    return "Unknown";
};

const formatChangeSide = value => {
    if (value === null || value === undefined || value === "") return "None";
    if (typeof value === "boolean") return value ? "Yes" : "No";
    if (typeof value === "object") return formatValue(value).replace(/`/g, "");
    return String(value);
};

const formatChanges = changes => {
    if (!changes?.length) return null;
    return changes.map(change => {
        const label = CHANGE_KEY_LABELS[change.key] ?? titleCase(change.key);
        if (change.key === "$add" || change.key === "$remove") {
            return `**${label}**\n${formatValue(change.new ?? change.old)}`;
        }
        return `**${label}**\n${formatInlineCode(formatChangeSide(change.old))} → ${formatInlineCode(formatChangeSide(change.new))}`;
    }).join("\n");
};

const formatExtra = extra => {
    if (!extra || typeof extra !== "object") return null;
    const lines = Object.entries(extra)
        .filter(([, value]) => value !== null && value !== undefined && value !== "")
        .map(([key, value]) => {
            const label = EXTRA_KEY_LABELS[key] ?? titleCase(key);
            if ((key === "channel" || key === "channelId") && (value?.id || /^\d{17,20}$/.test(String(value)))) {
                const id = value?.id ?? value;
                return `**${label}:** <#${id}>`;
            }
            return `**${label}:** ${formatValue(value)}`;
        });
    return lines.length ? lines.join("\n") : null;
};

const embedColorFor = entry => {
    if (SPECIAL_ACTION_COLORS[entry.action]) return SPECIAL_ACTION_COLORS[entry.action];
    return ACTION_STYLES[entry.actionType]?.color ?? 0x5865f2;
};

const embedTitleFor = entry => {
    const style = ACTION_STYLES[entry.actionType] ?? ACTION_STYLES.All;
    const name = AUDIT_EVENT_NAMES[entry.action] ?? `Audit Event ${entry.action}`;
    return `${style.emoji} ${titleCase(name)}`;
};

const markAuditEntryProcessed = (guildId, entryId) => {
    let processed = processedAuditEntries.get(guildId);
    if (!processed) {
        processed = new Set();
        processedAuditEntries.set(guildId, processed);
    }
    if (processed.has(entryId)) return false;
    processed.add(entryId);
    if (processed.size > 1000) {
        const oldest = processed.values().next().value;
        processed.delete(oldest);
    }
    return true;
};

const isBotLogChannelSetup = (guild, entry) => {
    if (entry.executorId !== client.user.id) return false;
    const setupActions = new Set([
        AuditLogEvent.ChannelCreate,
        AuditLogEvent.ChannelUpdate,
        AuditLogEvent.ChannelDelete,
        AuditLogEvent.ChannelOverwriteCreate,
        AuditLogEvent.ChannelOverwriteUpdate,
        AuditLogEvent.ChannelOverwriteDelete
    ]);
    if (!setupActions.has(entry.action)) return false;

    const targetId = entry.targetId ?? entry.target?.id;
    const channel = guild.channels.cache.get(targetId);
    if (channel?.parentId === AUDIT_LOG_CATEGORY_ID) return true;
    if (typeof channel?.name === "string" && LOG_CHANNEL_NAMES.has(channel.name)) return true;
    if (typeof entry.target?.name === "string" && LOG_CHANNEL_NAMES.has(entry.target.name)) return true;
    return false;
};

const getAuditLogCategory = async guild => {
    const category = await guild.channels.fetch(AUDIT_LOG_CATEGORY_ID).catch(() => null);
    if (!category || category.type !== ChannelType.GuildCategory) return null;
    return category;
};

const channelsInLogCategory = guild => guild.channels.cache.filter(channel => (
    String(channel.parentId) === AUDIT_LOG_CATEGORY_ID &&
    (channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildAnnouncement)
));

const ensureAuditLogChannelsInner = async guild => {
    const category = await getAuditLogCategory(guild);
    if (!category) return null;

    const me = guild.members.me ?? await guild.members.fetchMe();
    if (!me.permissions.has(PermissionFlagsBits.ManageChannels)) {
        console.error(`Missing Manage Channels in ${guild.name} (${guild.id}); cannot create audit log channels.`);
        return null;
    }
    if (!me.permissions.has(PermissionFlagsBits.ViewAuditLog)) {
        console.error(`Missing View Audit Log in ${guild.name} (${guild.id}); audit events cannot be read.`);
    }

    await guild.channels.fetch();

    const grouped = new Map();
    for (const channel of channelsInLogCategory(guild).values()) {
        const name = channel.name.toLowerCase();
        const matches = grouped.get(name) ?? [];
        matches.push(channel);
        grouped.set(name, matches);
    }

    for (const matches of grouped.values()) {
        matches.sort((left, right) => BigInt(left.id) < BigInt(right.id) ? -1 : 1);
        for (const extra of matches.slice(1)) {
            await extra.delete("Remove duplicate audit log channel").catch(error => {
                console.error(`Failed to delete duplicate channel ${extra.id}:`, error);
            });
            await sleep(400);
        }
    }

    const eventToChannel = new Map();

    for (const spec of AUDIT_LOG_CHANNEL_SPECS) {
        const events = spec.events.filter(event => typeof event === "number");
        if (!events.length) continue;

        let channel = channelsInLogCategory(guild).find(cached => cached.name.toLowerCase() === spec.name);
        if (!channel) {
            channel = await guild.channels.create({
                name: spec.name,
                type: ChannelType.GuildText,
                parent: category.id,
                topic: `Audit logs: ${events.map(event => AUDIT_EVENT_NAMES[event]).join(", ")}`,
                reason: "Create audit log channel"
            });
            await sleep(400);
        }

        for (const event of events) {
            eventToChannel.set(event, channel.id);
        }
        auditLogChannelsByGuild.set(guild.id, new Map(eventToChannel));
    }

    auditLogChannelsByGuild.set(guild.id, eventToChannel);
    return eventToChannel;
};

const ensureAuditLogChannels = guild => {
    const existing = auditLogSetupLocks.get(guild.id);
    if (existing) return existing;

    const pending = ensureAuditLogChannelsInner(guild)
        .catch(error => {
            console.error(`Failed to set up audit log channels in ${guild.name} (${guild.id}):`, error);
            return auditLogChannelsByGuild.get(guild.id) ?? null;
        })
        .finally(() => {
            if (auditLogSetupLocks.get(guild.id) === pending) {
                auditLogSetupLocks.delete(guild.id);
            }
        });

    auditLogSetupLocks.set(guild.id, pending);
    return pending;
};

const unmarkAuditEntry = (guildId, entryId) => {
    processedAuditEntries.get(guildId)?.delete(entryId);
};

const postAuditLogEntry = async (entry, guild) => {
    if (!entry?.id || !markAuditEntryProcessed(guild.id, entry.id)) return;
    if (isBotLogChannelSetup(guild, entry)) return;

    try {
        let eventToChannel = auditLogChannelsByGuild.get(guild.id);
        if (!eventToChannel?.size) {
            eventToChannel = await ensureAuditLogChannels(guild);
        }
        if (!eventToChannel?.size) {
            unmarkAuditEntry(guild.id, entry.id);
            return;
        }

        const channelId = eventToChannel.get(entry.action);
        if (!channelId) {
            console.error(`No log channel mapped for audit event ${entry.action} in ${guild.id}`);
            return;
        }

        let channel = await guild.channels.fetch(channelId).catch(() => null);
        if (!channel?.isTextBased()) {
            auditLogChannelsByGuild.delete(guild.id);
            eventToChannel = await ensureAuditLogChannels(guild);
            const rebuiltChannelId = eventToChannel?.get(entry.action);
            channel = rebuiltChannelId ? await guild.channels.fetch(rebuiltChannelId).catch(() => null) : null;
        }
        if (!channel?.isTextBased()) {
            unmarkAuditEntry(guild.id, entry.id);
            return;
        }

        await postToChannel(channel, entry);
    } catch (error) {
        unmarkAuditEntry(guild.id, entry.id);
        throw error;
    }
};

const postToChannel = async (channel, entry) => {
    const executor = entry.executor;
    const createdAt = entry.createdAt ?? new Date();
    const unix = Math.floor(createdAt.getTime() / 1000);
    const changes = formatChanges(entry.changes);
    const extra = formatExtra(entry.extra);
    const targetAvatar = entry.target?.displayAvatarURL?.({ size: 256 }) ?? entry.target?.iconURL?.({ size: 256 });

    const embed = new EmbedBuilder()
        .setColor(embedColorFor(entry))
        .setTitle(embedTitleFor(entry))
        .setDescription(`${formatTarget(entry)}`)
        .setAuthor({
            name: executor ? (executor.globalName ?? executor.tag ?? executor.username ?? "Unknown executor") : "Unknown executor",
            iconURL: executor?.displayAvatarURL?.({ size: 128 })
        })
        .addFields(
            { name: "Executor", value: truncate(mentionUser(executor)), inline: true },
            { name: "Target", value: truncate(formatTarget(entry)), inline: true },
            { name: "When", value: `<t:${unix}:F>\n<t:${unix}:R>`, inline: true }
        );

    if (entry.reason) {
        embed.addFields({ name: "Reason", value: truncate(entry.reason) });
    }
    if (changes) {
        embed.addFields({ name: "Changes", value: truncate(changes) });
    }
    if (extra) {
        embed.addFields({ name: "Details", value: truncate(extra) });
    }
    if (targetAvatar) {
        embed.setThumbnail(targetAvatar);
    }

    embed.setFooter({
        text: `${channel.guild.name} • ${entry.actionType ?? "Audit"} • ${entry.id}`
    });
    embed.setTimestamp(createdAt);

    await channel.send({ embeds: [embed] });
};

const ignoreExistingAuditLogs = async guild => {
    const logs = await guild.fetchAuditLogs({ limit: 100 });
    for (const entry of logs.entries.values()) {
        markAuditEntryProcessed(guild.id, entry.id);
    }
};

const pollAuditLogs = async guild => {
    const logs = await guild.fetchAuditLogs({ limit: 50 });
    const newestFirst = [...logs.entries.values()];
    for (const entry of newestFirst.reverse()) {
        try {
            await postAuditLogEntry(entry, guild);
        } catch (error) {
            console.error("Failed to post polled audit log entry:", error);
        }
    }
};

const startAuditLogPolling = guild => {
    if (auditLogPollStarted.has(guild.id)) return;
    auditLogPollStarted.add(guild.id);

    const tick = async () => {
        try {
            if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;
            await pollAuditLogs(guild);
        } catch (error) {
            console.error(`Failed to poll audit logs in ${guild.name} (${guild.id}):`, error);
        }
    };

    setInterval(tick, AUDIT_LOG_POLL_MS);
};

const setupGuildAuditLogs = async guild => {
    const category = await getAuditLogCategory(guild);
    if (!category) return;

    await ensureAuditLogChannels(guild);
    await ignoreExistingAuditLogs(guild).catch(error => {
        console.error(`Failed to read existing audit logs in ${guild.name} (${guild.id}):`, error);
    });
    startAuditLogPolling(guild);
};

client.once("clientReady", async () => {
    console.log(`Logged in as ${client.user.tag}`);
    for (const guild of client.guilds.cache.values()) {
        try {
            await setupGuildAuditLogs(guild);
        } catch (error) {
            console.error(`Failed to set up audit logging in ${guild.name} (${guild.id}):`, error);
        }
    }
});

client.on("guildCreate", async guild => {
    try {
        await setupGuildAuditLogs(guild);
    } catch (error) {
        console.error(`Failed to set up audit logging in ${guild.name} (${guild.id}):`, error);
    }
});

client.on("guildAuditLogEntryCreate", async (entry, guild) => {
    try {
        await postAuditLogEntry(entry, guild);
    } catch (error) {
        console.error("Failed to post audit log entry:", error);
    }
});

const assignDefaultMemberRole = async member => {
    if (member.user.bot) return;
    const assignedRoles = member.roles.cache.filter(role => role.id !== member.guild.id);
    if (assignedRoles.size > 0) return;

    const role = await member.guild.roles.fetch(DEFAULT_MEMBER_ROLE_ID);
    if (!role) {
        console.error(`Default member role ${DEFAULT_MEMBER_ROLE_ID} was not found in ${member.guild.name} (${member.guild.id}).`);
        return;
    }

    await member.roles.add(role, "Assign default role to a member with no roles");
    console.log(`Assigned default member role to ${member.user.tag} in ${member.guild.name}.`);
};

client.on("guildMemberAdd", member => {
    assignDefaultMemberRole(member).catch(error => {
        console.error(`Failed to assign default role to new member ${member.id}:`, error);
    });
});

client.on("guildMemberUpdate", (oldMember, newMember) => {
    const oldRoles = oldMember.roles.cache.filter(role => role.id !== oldMember.guild.id);
    const newRoles = newMember.roles.cache.filter(role => role.id !== newMember.guild.id);
    if (oldRoles.size > 0 && newRoles.size === 0) {
        assignDefaultMemberRole(newMember).catch(error => {
            console.error(`Failed to assign default role to member ${newMember.id}:`, error);
        });
    }
});

client.on("messageCreate", async message => {
    if (!message.guild || message.author.bot || !message.content.startsWith(PREFIX)) return;

    const [commandName, ...args] = message.content.slice(PREFIX.length).trim().split(/\s+/);
    const normalizedCommand = commandName?.toLowerCase();

    if (normalizedCommand === "timeout") {
        const replyTimeout = async content => {
            const payload = typeof content === "string"
                ? {
                    embeds: [
                        new EmbedBuilder()
                            .setColor(0xed4245)
                            .setDescription(content)
                            .setTimestamp()
                    ]
                }
                : content;
            const reply = await message.channel.send(payload);
            setTimeout(() => {
                reply.delete().catch(error => {
                    console.error(`Failed to auto-delete timeout response ${reply.id}:`, error);
                });
            }, 15_000);
            return reply;
        };
        try {
            await message.delete();
        } catch (error) {
            console.error(`Failed to immediately delete timeout command message ${message.id}:`, error);
        }

        const usage = {
            embeds: [
                new EmbedBuilder()
                    .setColor(0xed4245)
                    .setTitle("Timeout Command")
                    .addFields(
                        { name: "Format", value: `\`${PREFIX}timeout <reason> <@user|userId> <duration>\`` },
                        { name: "Duration", value: "Use seconds or minutes, from **10s** to **28m**." },
                        { name: "Example", value: `\`${PREFIX}timeout Spamming @member 10m\`` }
                    )
            ]
        };
        if (args.length < 3) {
            await replyTimeout(usage);
            return;
        }

        if (!message.member.permissions.has(PermissionFlagsBits.ModerateMembers)) {
            await replyTimeout("❌ You need **Moderate Members** permission to use this command.");
            return;
        }

        if (!message.guild.members.me?.permissions.has(PermissionFlagsBits.ModerateMembers)) {
            await replyTimeout("❌ I need **Moderate Members** permission to timeout members.");
            return;
        }

        const targetArgument = args[args.length - 2];
        const targetId = targetArgument.match(/^<@!?(\d+)>$/)?.[1] || targetArgument;
        if (!/^\d+$/.test(targetId)) {
            await replyTimeout(usage);
            return;
        }

        const durationMatch = args[args.length - 1].match(/^(\d+)(s|m)$/i);
        if (!durationMatch) {
            await replyTimeout(usage);
            return;
        }

        const durationAmount = Number(durationMatch[1]);
        const durationUnit = durationMatch[2].toLowerCase();
        const durationMs = durationAmount * (durationUnit === "s" ? 1000 : 60000);
        if (!Number.isSafeInteger(durationMs) || durationMs < 10_000 || durationMs > 28 * 60_000) {
            await replyTimeout("❌ Timeout duration must be between **10 seconds** and **28 minutes**.");
            return;
        }

        const reason = args.slice(0, -2).join(" ");
        if (!reason) {
            await replyTimeout(usage);
            return;
        }

        try {
            const target = await message.guild.members.fetch(targetId);
            if (target.id === message.author.id) {
                await replyTimeout("❌ You can't timeout yourself.");
                return;
            }
            if (target.user.bot) {
                await replyTimeout("❌ Bots can't be timed out.");
                return;
            }

            await target.timeout(durationMs, reason);
            const durationLabel = durationUnit === "s" ? "second" : "minute";
            const expiresAt = Math.floor((Date.now() + durationMs) / 1000);
            const embed = new EmbedBuilder()
                .setColor(0xe67e22)
                .setTitle("Member Timed Out")
                .setDescription(`${target} has been timed out.`)
                .addFields(
                    { name: "Member", value: `${target.user.tag}\n\`${target.id}\`` },
                    { name: "Moderator", value: `${message.author.tag}\n\`${message.author.id}\`` },
                    { name: "Duration", value: `${durationAmount} ${durationLabel}${durationAmount === 1 ? "" : "s"}` },
                    { name: "Reason", value: reason.slice(0, 1024) },
                    { name: "Expires", value: `<t:${expiresAt}:F>\n<t:${expiresAt}:R>` }
                )
                .setTimestamp();
            await replyTimeout({ embeds: [embed] });
        } catch (error) {
            console.error("Failed to timeout guild member:", error);
            await replyTimeout("❌ I couldn't timeout that member. Check permissions, role hierarchy, and the user ID.");
        }
        return;
    }

    if (normalizedCommand !== "clear") return;

    const reply = async content => {
        const sent = await message.channel.send(content);
        setTimeout(() => {
            sent.delete().catch(error => console.error("Failed to auto-delete clear command reply:", error));
        }, 2000);
        return sent;
    };

    if (!message.member.permissions.has(PermissionFlagsBits.Administrator)) {
        await reply("❌ You need **Administrator** permission to use this command.");
        return;
    }

    if (!message.guild.members.me?.permissionsIn(message.channel).has(PermissionFlagsBits.ManageMessages)) {
        await reply("❌ I need **Manage Messages** in this channel to clear messages.");
        return;
    }

    try {
        await message.delete();
    } catch (error) {
        console.error("Failed to delete clear command message:", error);
        await reply("❌ I couldn't delete your command message. Check my permissions and try again.");
        return;
    }

    if (
        args.length !== 1 ||
        !/^\d+$/.test(args[0]) ||
        Number(args[0]) < 0 ||
        Number(args[0]) > 100
    ) {
        await reply(`❌ Usage: \`${PREFIX}clear <0-100>\``);
        return;
    }

    const amount = Number(args[0]);
    if (amount === 0) {
        await reply("No messages were cleared.");
        return;
    }

    try {
        let deletedCount;
        if (amount === 1) {
            deletedCount = 1;
        } else {
            const messages = await message.channel.messages.fetch({ limit: amount - 1 });
            if (messages.size === 1) {
                await messages.first().delete();
                deletedCount = 2;
            } else if (messages.size === 0) {
                deletedCount = 1;
            } else {
                deletedCount = (await message.channel.bulkDelete(messages, true)).size + 1;
            }
        }

        await reply(`✅ Deleted **${deletedCount}** message${deletedCount === 1 ? "" : "s"}.`);
    } catch (error) {
        console.error("Failed to clear channel messages:", error);
        await reply("❌ I couldn't clear messages. Check my permissions and try again.");
    }
});

client.login(TOKEN).catch(error => {
    console.error("Failed to log in to Discord:", error);
    process.exitCode = 1;
});
