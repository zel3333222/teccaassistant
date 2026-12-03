const {
    ActionRowBuilder,
    AttachmentBuilder,
    ButtonBuilder,
    ButtonStyle,
    ChannelType,
    EmbedBuilder,
    PermissionFlagsBits,
    StringSelectMenuBuilder,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle
} = require("discord.js");

const TICKET_PANEL_CHANNEL_ID = "1568128168555192400";
const TICKET_CATEGORY_ID = "1568128089266061352";
const TICKET_LOG_CHANNEL_ID = "1568129292540579900";
const TICKET_STAFF_ROLE_IDS = [
    "1559749525847937055",
    "1559749238177538220",
    "1559759195128070295",
    "1559755270349914173",
    "1559765145670918175"
];

const TICKET_TYPES = [
    { label: "Whitelist", value: "whitelist", description: "Apply for server whitelist or get help with your application." },
    { label: "Support tickets", value: "support", description: "Report a problem or get help with gameplay or the server." },
    { label: "Suggestions", value: "suggestions", description: "Suggest improvements, features, events, or other ideas." },
    { label: "Questions", value: "questions", description: "Ask about rules, gameplay, server features, or procedures." },
    { label: "Request", value: "request", description: "Request assistance, services, or an in-server action." }
];

const ticketCreationLocks = new Set();
const ticketTopicPrefix = "ticket-system|";
const ticketDeletionTimers = new Map();
const TICKET_DELETE_DELAY_MS = 15_000;

const getTicketMetadata = channel => {
    if (!channel.topic?.startsWith(ticketTopicPrefix)) return null;

    const ownerId = channel.topic.match(/(?:^|\|)owner=(\d+)/)?.[1];
    const type = channel.topic.match(/(?:^|\|)type=([a-z-]+)/)?.[1];
    const status = channel.topic.match(/(?:^|\|)status=(open|closed)/)?.[1];
    const claimedBy = channel.topic.match(/(?:^|\|)claim=(\d+|none)/)?.[1];
    const controlsId = channel.topic.match(/(?:^|\|)controls=(\d+|none)/)?.[1] ?? "none";
    const deleteAt = channel.topic.match(/(?:^|\|)deleteAt=(\d+|none)/)?.[1] ?? "none";
    if (!ownerId || !type || !status || !claimedBy) return null;
    return { ownerId, type, status, claimedBy, controlsId, deleteAt };
};

const isStaff = (member, staffRoleIds) => (
    member.permissions.has(PermissionFlagsBits.ManageChannels) ||
    staffRoleIds.some(roleId => member.roles.cache.has(roleId))
);

const buildTicketPanel = () => {
    const menu = new StringSelectMenuBuilder()
        .setCustomId("ticket:select")
        .setPlaceholder("Choose the type of ticket you need")
        .setMinValues(1)
        .setMaxValues(1)
        .addOptions(TICKET_TYPES);

    return {
        embeds: [
            new EmbedBuilder()
                .setColor(0x5865f2)
                .setTitle("Open a ticket")
                .setDescription("Choose an option below to open a private ticket. A staff member will help you as soon as possible.")
        ],
        components: [new ActionRowBuilder().addComponents(menu)]
    };
};

const buildTicketControls = status => {
    const buttons = [];
    if (status === "open") {
        buttons.push(new ButtonBuilder().setCustomId("ticket:claim").setLabel("Claim").setStyle(ButtonStyle.Primary));
        buttons.push(new ButtonBuilder().setCustomId("ticket:close").setLabel("Close").setStyle(ButtonStyle.Danger));
    } else {
        buttons.push(new ButtonBuilder().setCustomId("ticket:closed").setLabel("Closed").setStyle(ButtonStyle.Secondary).setDisabled(true));
    }
    return new ActionRowBuilder().addComponents(buttons);
};

const setupTicketPanel = async client => {
    const panelChannel = await client.channels.fetch(TICKET_PANEL_CHANNEL_ID);
    if (!panelChannel?.isTextBased() || !panelChannel.messages) {
        throw new Error(`Ticket panel channel ${TICKET_PANEL_CHANNEL_ID} is missing or is not a text channel.`);
    }

    const recentMessages = await panelChannel.messages.fetch({ limit: 50 });
    const existingPanel = recentMessages.find(message => (
        message.author.id === client.user.id &&
        message.components.some(row => row.components.some(component => component.customId === "ticket:select"))
    ));
    if (existingPanel) {
        await existingPanel.edit(buildTicketPanel());
        console.log(`Updated ticket panel in channel ${TICKET_PANEL_CHANNEL_ID}.`);
    } else {
        await panelChannel.send(buildTicketPanel());
        console.log(`Created ticket panel in channel ${TICKET_PANEL_CHANNEL_ID}.`);
    }
};

const getTicketChannel = interaction => {
    const channel = interaction.channel;
    if (!channel || channel.parentId !== TICKET_CATEGORY_ID || !getTicketMetadata(channel)) {
        throw new Error("This action can only be used inside a ticket channel.");
    }
    return channel;
};

const sendTicketLog = async (client, { action, channel, ownerId, actor, transcript }) => {
    const logChannel = await client.channels.fetch(TICKET_LOG_CHANNEL_ID);
    if (!logChannel?.isTextBased() || !logChannel.send) {
        throw new Error(`Ticket log channel ${TICKET_LOG_CHANNEL_ID} is missing or is not a text channel.`);
    }

    const metadata = getTicketMetadata(channel);
    const type = TICKET_TYPES.find(ticketType => ticketType.value === metadata?.type)?.label ?? metadata?.type ?? "Unknown";
    const embed = new EmbedBuilder()
        .setColor(action === "Closed" ? 0xed4245 : 0x5865f2)
        .setTitle(`Ticket ${action}`)
        .addFields(
            { name: "Ticket", value: `<#${channel.id}>`, inline: true },
            { name: "Type", value: type, inline: true },
            { name: "Opened by", value: `<@${ownerId}>`, inline: true },
            { name: "Action by", value: `<@${actor.id}>`, inline: true }
        )
        .setTimestamp();

    const message = { embeds: [embed], allowedMentions: { parse: [] } };
    if (transcript) {
        message.files = [new AttachmentBuilder(transcript, { name: `${channel.name}-transcript.txt` })];
    }
    return logChannel.send(message);
};

const createTranscript = async channel => {
    const collected = [];
    let before;

    while (collected.length < 1000) {
        const page = await channel.messages.fetch({
            limit: Math.min(100, 1000 - collected.length),
            ...(before ? { before } : {})
        });
        if (page.size === 0) break;
        collected.push(...page.values());
        before = page.last().id;
        if (page.size < 100) break;
    }

    const lines = collected.reverse().map(message => {
        const time = message.createdAt.toISOString();
        const author = `${message.author.tag} (${message.author.id})`;
        const content = message.content || "";
        const attachments = [...message.attachments.values()].map(attachment => attachment.url);
        return [`[${time}] ${author}: ${content}`, ...attachments.map(url => `  Attachment: ${url}`)].join("\n");
    });

    if (collected.length === 1000) lines.push("[Transcript limited to the most recent 1,000 messages.]");
    return Buffer.from(lines.join("\n\n") || "No messages in this ticket.", "utf8");
};

const updateTicketStatus = async (channel, metadata, status, deleteAt = "none") => {
    const ownerOverwrite = status === "closed"
        ? {
            ViewChannel: true,
            ReadMessageHistory: true,
            SendMessages: false,
            AttachFiles: false
        }
        : {
            ViewChannel: true,
            ReadMessageHistory: true,
            SendMessages: true,
            AttachFiles: true
        };

    const updates = [
        channel.permissionOverwrites.edit(metadata.ownerId, ownerOverwrite),
        channel.setTopic(`${ticketTopicPrefix}owner=${metadata.ownerId}|type=${metadata.type}|status=${status}|claim=${metadata.claimedBy}|controls=${metadata.controlsId}|deleteAt=${deleteAt}`),
        channel.setName(status === "closed" ? channel.name.replace(/^ticket-/, "closed-") : channel.name.replace(/^closed-/, "ticket-"))
    ];
    if (metadata.controlsId !== "none") {
        updates.push(channel.messages.fetch(metadata.controlsId).then(controlsMessage => (
            controlsMessage.edit({ components: [buildTicketControls(status)] })
        )));
    }
    await Promise.all(updates);
};

const scheduleTicketDeletion = (channel, deleteAt) => {
    if (!/^\d+$/.test(deleteAt)) return;
    const existing = ticketDeletionTimers.get(channel.id);
    if (existing) clearTimeout(existing);

    const delay = Math.max(0, Number(deleteAt) - Date.now());
    const timer = setTimeout(async () => {
        ticketDeletionTimers.delete(channel.id);
        try {
            await channel.delete("Ticket closed; automatic deletion after 15 seconds");
        } catch (error) {
            console.error(`Failed to automatically delete closed ticket ${channel.id}:`, error);
        }
    }, delay);
    ticketDeletionTimers.set(channel.id, timer);
};

const resumeTicketDeletions = async client => {
    for (const guild of client.guilds.cache.values()) {
        await guild.channels.fetch();
        for (const channel of guild.channels.cache.values()) {
            if (channel.parentId !== TICKET_CATEGORY_ID) continue;
            const metadata = getTicketMetadata(channel);
            if (metadata?.status === "closed" && metadata.deleteAt !== "none") {
                scheduleTicketDeletion(channel, metadata.deleteAt);
            }
        }
    }
};

const openTicket = async (interaction, client, selectedType) => {
    await interaction.deferReply({ ephemeral: true });
    const lockKey = `${interaction.guildId}:${interaction.user.id}`;
    if (ticketCreationLocks.has(lockKey)) {
        await interaction.editReply("Your ticket is already being created. Please wait a moment.");
        return;
    }

    ticketCreationLocks.add(lockKey);
    try {
        const guild = interaction.guild;
        await guild.channels.fetch();
        const existingTicket = guild.channels.cache.find(channel => (
            channel.parentId === TICKET_CATEGORY_ID &&
            getTicketMetadata(channel)?.ownerId === interaction.user.id &&
            getTicketMetadata(channel)?.status === "open"
        ));
        if (existingTicket) {
            await interaction.editReply(`You already have an open ticket: <#${existingTicket.id}>`);
            return;
        }

        const category = await guild.channels.fetch(TICKET_CATEGORY_ID);
        if (!category || category.type !== ChannelType.GuildCategory) {
            throw new Error(`Ticket category ${TICKET_CATEGORY_ID} is missing or is not a category.`);
        }

        await guild.roles.fetch();
        const staffRoles = TICKET_STAFF_ROLE_IDS.filter(roleId => guild.roles.cache.has(roleId));
        if (staffRoles.length === 0) {
            throw new Error("None of the configured ticket staff roles exist in this server.");
        }
        const missingRoles = TICKET_STAFF_ROLE_IDS.filter(roleId => !guild.roles.cache.has(roleId));
        if (missingRoles.length) {
            console.error(`Ticket staff roles not found in ${guild.name}: ${missingRoles.join(", ")}`);
        }

        const botMember = guild.members.me ?? await guild.members.fetchMe();
        if (!botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
            throw new Error("The bot needs Manage Channels permission to create tickets.");
        }

        const type = TICKET_TYPES.find(ticketType => ticketType.value === selectedType);
        if (!type) throw new Error("Unknown ticket type selected.");
        const safeUsername = interaction.user.username.toLowerCase().replace(/[^a-z0-9-]/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "user";
        const channelName = `ticket-${type.value}-${safeUsername}`.slice(0, 100);
        const details = interaction.fields.getTextInputValue("ticket:details").trim();
        if (!details) {
            await interaction.editReply("Please provide details before opening a ticket.");
            return;
        }
        const overwrites = [
            {
                id: guild.roles.everyone.id,
                deny: [PermissionFlagsBits.ViewChannel]
            },
            {
                id: interaction.user.id,
                allow: [
                    PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.ReadMessageHistory,
                    PermissionFlagsBits.SendMessages,
                    PermissionFlagsBits.AttachFiles
                ]
            },
            {
                id: client.user.id,
                allow: [
                    PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.ReadMessageHistory,
                    PermissionFlagsBits.SendMessages,
                    PermissionFlagsBits.ManageChannels,
                    PermissionFlagsBits.ManageMessages,
                    PermissionFlagsBits.AttachFiles
                ]
            },
            ...staffRoles.map(id => ({
                id,
                allow: [
                    PermissionFlagsBits.ViewChannel,
                    PermissionFlagsBits.ReadMessageHistory,
                    PermissionFlagsBits.SendMessages,
                    PermissionFlagsBits.AttachFiles
                ]
            }))
        ];

        const channel = await guild.channels.create({
            name: channelName,
            type: ChannelType.GuildText,
            parent: category.id,
            topic: `${ticketTopicPrefix}owner=${interaction.user.id}|type=${type.value}|status=open|claim=none|controls=none|deleteAt=none`,
            permissionOverwrites: overwrites,
            reason: `Ticket opened by ${interaction.user.tag}`
        });

        const controlsMessage = await channel.send({
            content: `<@${interaction.user.id}>`,
            embeds: [
                new EmbedBuilder()
                    .setColor(0x5865f2)
                    .setTitle(`${type.label} ticket`)
                    .setDescription(details)
                    .addFields({ name: "Opened by", value: `<@${interaction.user.id}>` })
                    .setTimestamp()
            ],
            components: [buildTicketControls("open")],
            allowedMentions: { users: [interaction.user.id] }
        });
        await channel.setTopic(`${ticketTopicPrefix}owner=${interaction.user.id}|type=${type.value}|status=open|claim=none|controls=${controlsMessage.id}|deleteAt=none`);

        let logWarning = "";
        try {
            await sendTicketLog(client, { action: "Opened", channel, ownerId: interaction.user.id, actor: interaction.user });
        } catch (error) {
            console.error(`Failed to log ticket ${channel.id} opening:`, error);
            logWarning = " Ticket logging failed; please notify a server administrator.";
        }
        await interaction.editReply(`Your ${type.label.toLowerCase()} ticket is ready: <#${channel.id}>.${logWarning}`);
    } finally {
        ticketCreationLocks.delete(lockKey);
    }
};

const handleTicketInteraction = async (interaction, client) => {
    if (interaction.isStringSelectMenu() && interaction.customId === "ticket:select") {
        const type = TICKET_TYPES.find(ticketType => ticketType.value === interaction.values[0]);
        if (!type) throw new Error("Unknown ticket type selected.");

        const modal = new ModalBuilder()
            .setCustomId(`ticket:open:${type.value}`)
            .setTitle(`${type.label} ticket`);
        const details = new TextInputBuilder()
            .setCustomId("ticket:details")
            .setLabel("What do you need help with?")
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder("Please include the details staff need to help you.")
            .setMaxLength(1000)
            .setRequired(true);
        modal.addComponents(new ActionRowBuilder().addComponents(details));
        await interaction.showModal(modal);
        return;
    }

    if (interaction.isModalSubmit() && interaction.customId.startsWith("ticket:open:")) {
        const selectedType = interaction.customId.slice("ticket:open:".length);
        const type = TICKET_TYPES.find(ticketType => ticketType.value === selectedType);
        if (!type) throw new Error("Unknown ticket type selected.");
        await openTicket(interaction, client, selectedType);
        return;
    }

    if (!interaction.isButton() || !["ticket:claim", "ticket:close"].includes(interaction.customId)) return;
    await interaction.deferReply({ ephemeral: true });

    const channel = getTicketChannel(interaction);
    const metadata = getTicketMetadata(channel);
    const member = await interaction.guild.members.fetch(interaction.user.id);
    const staff = isStaff(member, TICKET_STAFF_ROLE_IDS);

    if (interaction.customId === "ticket:claim") {
        if (!staff) {
            await interaction.editReply("Only ticket staff can claim tickets.");
            return;
        }
        if (metadata.status !== "open") {
            await interaction.editReply("This ticket is closed.");
            return;
        }
        if (metadata.claimedBy !== "none") {
            await interaction.editReply(`This ticket is already claimed by <@${metadata.claimedBy}>.`);
            return;
        }

        await channel.setTopic(`${ticketTopicPrefix}owner=${metadata.ownerId}|type=${metadata.type}|status=${metadata.status}|claim=${interaction.user.id}|controls=${metadata.controlsId}|deleteAt=${metadata.deleteAt}`);
        await channel.send(`This ticket has been claimed by <@${interaction.user.id}>.`);
        try {
            await sendTicketLog(client, { action: "Claimed", channel, ownerId: metadata.ownerId, actor: interaction.user });
            await interaction.editReply("You claimed this ticket.");
        } catch (error) {
            console.error(`Failed to log ticket ${channel.id} claim:`, error);
            await interaction.editReply("You claimed this ticket, but the action could not be written to the ticket log.");
        }
        return;
    }

    if (interaction.customId === "ticket:close") {
        if (!staff && interaction.user.id !== metadata.ownerId) {
            await interaction.editReply("Only the ticket owner or ticket staff can close this ticket.");
            return;
        }
        if (metadata.status === "closed") {
            await interaction.editReply("This ticket is already closed.");
            return;
        }

        const deleteAt = String(Date.now() + TICKET_DELETE_DELAY_MS);
        await updateTicketStatus(channel, metadata, "closed", deleteAt);
        scheduleTicketDeletion(channel, deleteAt);
        await interaction.editReply("Ticket closed. This channel will be deleted 15 seconds after you clicked Close. The transcript is being saved to the ticket log.");

        void (async () => {
            try {
                const transcript = await createTranscript(channel);
                await sendTicketLog(client, { action: "Closed", channel, ownerId: metadata.ownerId, actor: interaction.user, transcript });
            } catch (error) {
                console.error(`Failed to finish closing ticket ${channel.id}:`, error);
                await interaction.followUp({
                    content: "The ticket is closed and will still be deleted 15 seconds after you clicked Close, but transcript delivery failed. Please notify staff.",
                    ephemeral: true
                }).catch(replyError => {
                    console.error(`Failed to notify user about ticket ${channel.id} transcript failure:`, replyError);
                });
            }
        })();
    }
};

const initializeTicketSystem = client => {
    client.once("clientReady", () => {
        setupTicketPanel(client).catch(error => {
            console.error("Failed to set up the ticket panel:", error);
        });
        resumeTicketDeletions(client).catch(error => {
            console.error("Failed to resume scheduled ticket deletions:", error);
        });
    });

    client.on("interactionCreate", async interaction => {
        try {
            await handleTicketInteraction(interaction, client);
        } catch (error) {
            console.error("Failed to handle ticket interaction:", error);
            const response = {
                content: "The ticket action failed. Please try again or contact a server administrator.",
                ephemeral: true
            };
            if (interaction.deferred || interaction.replied) {
                await interaction.followUp(response).catch(replyError => {
                    console.error("Failed to send ticket interaction error to user:", replyError);
                });
            } else if (interaction.isRepliable()) {
                await interaction.reply(response).catch(replyError => {
                    console.error("Failed to send ticket interaction error to user:", replyError);
                });
            }
        }
    });
};

module.exports = initializeTicketSystem;
