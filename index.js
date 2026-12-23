const {
Client,
  GatewayIntentBits,
  Events,
  ButtonBuilder,
  ActionRowBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  EmbedBuilder
 = require('discord.js');

const TOKENS = [
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
];

const clients = [];
const activeFloods = new Map(); // userId => { abort: AbortController }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function tryDM(client, userId, content) {
  try {
    const user = await client.users.fetch(userId);
    await user.send(content);
    return true;
  } catch (e) {
    return false;
  }
}

async function floodUser(targetId, content, countPerBot, abort) {
  let totalSent = 0;
  let totalFail = 0;

  const tasks = clients.map(async (cl) => {
    let sent = 0, fail = 0;
    for (let i = 0; i < countPerBot; i++) {
      if (abort.signal.aborted) break;
      const ok = await tryDM(cl, targetId, content);
      if (ok) sent++; else fail++;
      await sleep(400 + Math.random() * 600);
    }
    return { sent, fail };
  });

  const results = await Promise.all(tasks);
  for (const r of results) {
    totalSent += r.sent;
    totalFail += r.fail;
  }
  return { totalSent, totalFail };
}

TOKENS.forEach((tok, i) => {
  const cl = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildMembers
    ]
  });

  cl.once(Events.ClientReady, () => {
    console.log(`בוט ${i+1} מחובר: ${cl.user.tag}`);
  });

  if (i === 0) {
    cl.on(Events.MessageCreate, async (msg) => {
      if (msg.author.bot || !msg.guild) return;

      if (msg.content === '!פאנל' || msg.content === '!panel') {
        const btn = new ButtonBuilder()
          .setCustomId('open_flood_modal')
          .setLabel('פתח פאנל הצפה')
          .setStyle(ButtonStyle.Danger);

        await msg.reply({
          content: 'לחץ על הכפתור כדי להתחיל להציף משתמש בהודעות מכל הבוטים:',
          components: [new ActionRowBuilder().addComponents(btn)]
        });
      }

      if (msg.content.startsWith('!עצור') || msg.content.startsWith('!stop')) {
        const targetId = msg.content.split(' ')[1];
        if (!targetId) return msg.reply('שימוש: `!עצור userId`');
        const st = activeFloods.get(targetId);
        if (!st) return msg.reply('אין הצפה פעילה למשתמש הזה.');
        st.abort.abort();
        activeFloods.delete(targetId);
        return msg.reply(`⛔ עצרתי את ההצפה ל-${targetId}.`);
      }

      if (msg.content === '!סטטוס' || msg.content === '!status') {
        return msg.reply(`בוטים מחוברים: ${clients.length} | הצפות פעילות: ${activeFloods.size}`);
      }
    });

    cl.on(Events.InteractionCreate, async (interaction) => {
      if (interaction.isButton() && interaction.customId === 'open_flood_modal') {
        const idInput = new TextInputBuilder()
          .setCustomId('target_id')
          .setLabel('מזהה משתמש (User ID) לצפה')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('למשל: 123456789012345678')
          .setRequired(true)
          .setMinLength(15)
          .setMaxLength(25);

        const contentInput = new TextInputBuilder()
          .setCustomId('message')
          .setLabel('תוכן ההודעה')
          .setStyle(TextInputStyle.Paragraph)
          .setPlaceholder('מה לכתוב בהודעות?')
          .setRequired(true)
          .setMaxLength(500);

        const countInput = new TextInputBuilder()
          .setCustomId('count')
          .setLabel('כמה הודעות כל בוט ישלח? (1-30)')
          .setStyle(TextInputStyle.Short)
          .setPlaceholder('10')
          .setRequired(true)
          .setMinLength(1)
          .setMaxLength(2);

        const modal = new ModalBuilder()
          .setCustomId('flood_modal')
          .setTitle('הגדרות הצפה')
          .addComponents(
            new ActionRowBuilder().addComponents(idInput),
            new ActionRowBuilder().addComponents(contentInput),
            new ActionRowBuilder().addComponents(countInput)
          );

        await interaction.showModal(modal);
      }

      if (interaction.isModalSubmit() && interaction.customId === 'flood_modal') {
        const targetId = interaction.fields.getTextInputValue('target_id');
        const content = interaction.fields.getTextInputValue('message');
        let count = parseInt(interaction.fields.getTextInputValue('count'));
        if (isNaN(count) || count < 1) count = 10;
        if (count > 30) count = 30;

        if (!/^\d{17,19}$/.test(targetId)) {
          return interaction.reply({ content: 'מזהה משתמש לא תקין.', ephemeral: true });
        }

        if (activeFloods.has(targetId)) {
          return interaction.reply({ content: 'כבר רץ הצפה למשתמש הזה.', ephemeral: true });
        }

        const abort = new AbortController();
        activeFloods.set(targetId, { abort });

        await interaction.reply({ content: `🚀 מתחיל הצפה ל-<@${targetId}> מכל ${clients.length} הבוטים.\nכל בוט ישלח עד ${count} הודעות.\nכדי לעצור: \`!עצור ${targetId}\`` });

        const { totalSent, totalFail } = await floodUser(targetId, content, count, abort);
        activeFloods.delete(targetId);

        const embed = new EmbedBuilder()
          .setColor(totalSent > totalFail ? 0x00ff00 : 0xff0000)
          .setTitle('ההצפה הסתיימה')
          .addFields(
            { name: 'יעד', value: `<@${targetId}>`, inline: true },
            { name: 'נשלחו בהצלחה', value: String(totalSent), inline: true },
            { name: 'נכשלו', value: String(totalFail), inline: true },
            { name: 'בוטים', value: String(clients.length), inline: true }
          );

        try {
          await interaction.channel.send({ embeds: [embed] });
        } catch (e) {}
      }
    });
  }

  cl.login(tok).catch(err => console.error(`בוט ${i+1} נכשל בהתחברות:`, err.message));
  clients.push(cl);
});
