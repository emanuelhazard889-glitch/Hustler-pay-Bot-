const TelegramBot = require('node-telegram-bot-api');
const mongoose = require('mongoose');
const http = require('http'); // ለ Dummy Server

// 1. መሠረታዊ መረጃዎች
const TOKEN = process.env.BOT_TOKEN || '8700575254:AAE8k1zbXSZA0v1MeiLQcX0qr-uH6vOQMc4';
const ADMIN_ID = 8319043148;
const MONGO_URL = process.env.MONGO_URL || 'mongodb+srv://Alpha:406976aaa@cluster0.sgcjmyi.mongodb.net/omega_bot?retryWrites=true&w=majority';
const PROOF_CHANNEL = '@hustler_fx_pay_proof'; // የላክከው ቻናል

const bot = new TelegramBot(TOKEN, { polling: true });

// 2. MongoDB Schemas እና ዳታዎችን በአንድ ጊዜ የማጽጃ ኮድ (Reset)
mongoose.connect(MONGO_URL).then(async () => {
    console.log("Database Connected Successfully");
    
    // ⚠️ ሁሉንም የዩዘር ባላንስ እና ዳታዎች ሙሉ በሙሉ ለማጽዳት
    await User.deleteMany({});
    await Channel.deleteMany({});
    await Config.updateOne({ key: "main" }, { totalWithdrawn: 0, refReward: 2 }, { upsert: true });
    console.log("All users and data have been completely reset!");

}).catch(err => console.log(err));

const User = mongoose.model('User', { 
    userId: Number, 
    balance: { type: Number, default: 0 }, 
    wallet: String, 
    refs: { type: Number, default: 0 }, 
    referrer: Number, 
    verified: { type: Boolean, default: false } 
});

const Channel = mongoose.model('Channel', { 
    channelId: String, 
    link: String 
});

const Config = mongoose.model('Config', { 
    key: String, 
    refReward: { type: Number, default: 2 }, 
    totalWithdrawn: { type: Number, default: 0 } 
});

// State Management
const userStates = {};
let botUsername = '';
bot.getMe().then(me => botUsername = me.username);

// የ Configuration ማስተካከያ 
async function initConfig() {
    let conf = await Config.findOne({ key: "main" });
    if (!conf) await Config.create({ key: "main", refReward: 2, totalWithdrawn: 0 });
}
initConfig();

// --- 3. Start እና Force Join ሎጂክ ---
bot.onText(/\/start(.*)/, async (msg, match) => {
    const chatId = msg.chat.id;
    const text = match[1].trim();
    const firstName = msg.from.first_name || "ተጠቃሚ";
    
    let referrer = null;
    if (text && !isNaN(text) && Number(text) !== chatId) {
        referrer = Number(text);
    }

    let user = await User.findOne({ userId: chatId });
    if (!user) {
        user = await User.create({ userId: chatId, referrer: referrer });
    }

    sendForceJoin(chatId, firstName);
});

async function sendForceJoin(chatId, firstName = "") {
    const channels = await Channel.find();
    let keyboard = [];
    let row = [];
    
    channels.forEach((ch, index) => {
        let url = ch.link.startsWith('http') ? ch.link : `https://t.me/${ch.link.replace('@', '')}`;
        row.push({ text: `Sponsor ${index + 1}`, url: url });
        if (row.length === 2) {
            keyboard.push(row);
            row = [];
        }
    });
    if (row.length > 0) keyboard.push(row);

    keyboard.push([{ text: "✅ Verify", callback_data: "verify" }]);

    const captionMsg = `ሰላም ${firstName}፣ እንኳን ደህና መጡ ወደ Hustler fx pay bot!\n\nበቅድሚያ እነዚህን ቻናሎች ይቀላቀሉ፡`;

    bot.sendPhoto(chatId, "5454.jpg", {
        caption: captionMsg,
        reply_markup: { inline_keyboard: keyboard }
    }).catch(err => console.log("Force join error: ", err));
}

// ዋናውን ሜኑ በ ቡናማ (Brown) ኢሞጂ እና እንደ ምስሉ አቀማመጥ ማስተካከል
function showMainMenu(chatId) {
    const opts = {
        reply_markup: {
            keyboard: [
                [{ text: "🤎 👤 አካውንት" }, { text: "🤎 👥 ግብዣ" }],
                [{ text: "🤎 ⚙️ Set Wallet" }],
                [{ text: "🤎 💸 ማውጣት" }, { text: "🤎 📊 Stats" }],
                [{ text: "🤎 🏆 Leaderboard" }]
            ],
            resize_keyboard: true,
            is_persistent: true
        }
    };
    bot.sendMessage(chatId, "ወደ ዋናው ማውጫ ገብተዋል:", opts);
}

// --- 4. Callbacks (Inline Buttons ለ Verify እና Admin) ---
bot.on('callback_query', async (query) => {
    const chatId = query.message.chat.id;
    const data = query.data;
    const user = await User.findOne({ userId: chatId });
    const conf = await Config.findOne({ key: "main" });

    if (data === 'verify') {
        const channels = await Channel.find();
        let allJoined = true;
        
        for (let ch of channels) {
            try {
                let member = await bot.getChatMember(ch.channelId, chatId);
                if (member.status === 'left' || member.status === 'kicked') {
                    allJoined = false;
                    break;
                }
            } catch (e) {
                allJoined = false; 
            }
        }

        if (allJoined) {
            if (!user.verified) {
                user.verified = true;
                await user.save();
                
                if (user.referrer) {
                    let refUser = await User.findOne({ userId: user.referrer });
                    if (refUser) {
                        refUser.balance += conf.refReward;
                        refUser.refs += 1;
                        await refUser.save();
                        bot.sendMessage(user.referrer, `🎉 በአንተ ሊንክ አንድ ሰው ገብቶ Verify አድርጓል! ${conf.refReward} ብር ተጨምሮልሃል።`);
                    }
                }
            }
            bot.deleteMessage(chatId, query.message.message_id).catch(()=>{});
            showMainMenu(chatId);
        } else {
            bot.answerCallbackQuery(query.id, { text: "ሁሉንም ቻናሎች join አላደረጉም!", show_alert: true });
        }
        return;
    }

    // Admin Callbacks
    if (chatId !== ADMIN_ID) return;

    if (data === 'admin_broadcast') {
        userStates[chatId] = 'WAITING_BROADCAST';
        bot.sendMessage(chatId, "ለሁሉም የቦት ተጠቃሚዎች በግድ የሚላከውን መልዕክት ይጻፉ:");
    }
    if (data === 'admin_add_channel') {
        userStates[chatId] = 'WAITING_CHANNEL_ID';
        bot.sendMessage(chatId, "የቻናሉን ዩዘርኔም (ለምሳሌ @mychannel) ወይም ቻናል ID ያስገቡ:");
    }
    if (data === 'admin_remove_channel') {
        const channels = await Channel.find();
        if (channels.length === 0) return bot.sendMessage(chatId, "በአሁኑ ሰዓት Force join ላይ ቻናል የለም።");
        let keys = channels.map(ch => [{ text: `❌ አጥፋ: ${ch.channelId}`, callback_data: `remch_${ch._id}` }]);
        bot.sendMessage(chatId, "ከ force join ላይ ለማጥፋት የሚፈልጉትን ቻናል ይምረጡ:", { reply_markup: { inline_keyboard: keys } });
    }
    if (data.startsWith('remch_')) {
        let chId = data.split('_')[1];
        await Channel.findByIdAndDelete(chId);
        bot.sendMessage(chatId, "ቻናሉ ከ force join ላይ ተሰርዟል!");
    }
    if (data === 'admin_ref_income') {
        userStates[chatId] = 'WAITING_REF_AMOUNT';
        bot.sendMessage(chatId, "የአንድ ሰው ጋብዣ ክፍያ ስንት ብር ይሁን? (በነጥብም ይቻላል):");
    }
    if (data === 'admin_channel_post') {
        userStates[chatId] = 'WAITING_CHANNEL_POST';
        bot.sendMessage(chatId, "ወደ ቻናሎቹ የሚላከውን መልዕክት ይጻፉ:");
    }
    if (data === 'admin_add_balance') {
        userStates[chatId] = 'WAITING_USER_ID_BALANCE';
        bot.sendMessage(chatId, "የተጠቃሚውን User ID ያስገቡ:");
    }
});

// --- 5. Message Input Handler ---
bot.on('message', async (msg) => {
    if (!msg.text || msg.text.startsWith('/')) return;
    const chatId = msg.chat.id;
    const text = msg.text;
    const firstName = msg.from.first_name || "ተጠቃሚ";
    const state = userStates[chatId];
    
    const user = await User.findOne({ userId: chatId });
    const conf = await Config.findOne({ key: "main" });

    const mainButtons = ["🤎 👤 አካውንት", "🤎 💸 ማውጣት", "🤎 ⚙️ Set Wallet", "🤎 📊 Stats", "🤎 👥 ግብዣ", "🤎 🏆 Leaderboard"];
    
    if (mainButtons.some(btn => text.includes(btn.replace("🤎 ", "")))) {
        
        // Force Join Leave ማረጋገጫ
        const channels = await Channel.find();
        let leftChannels = [];
        
        for (let ch of channels) {
            try {
                let member = await bot.getChatMember(ch.channelId, chatId);
                if (member.status === 'left' || member.status === 'kicked') {
                    leftChannels.push(ch);
                }
            } catch (e) {
                leftChannels.push(ch);
            }
        }

        if (leftChannels.length > 0) {
            if (user && user.verified) {
                user.verified = false;
                await user.save();
            }

            let keyboard = [];
            let row = [];
            
            leftChannels.forEach((ch, index) => {
                let url = ch.link.startsWith('http') ? ch.link : `https://t.me/${ch.link.replace('@', '')}`;
                row.push({ text: `Sponsor ${index + 1}`, url: url });
                if (row.length === 2) {
                    keyboard.push(row);
                    row = [];
                }
            });
            if (row.length > 0) keyboard.push(row);
            keyboard.push([{ text: "✅ Verify", callback_data: "verify" }]);

            return bot.sendPhoto(chatId, "5454.jpg", {
                caption: "❌ አገልግሎቱን ለመቀጠል እባክዎ ከወጡባቸው ቻናሎች ተመልሰው ይቀላቀሉና Verify ያድርጉ!",
                reply_markup: { inline_keyboard: keyboard }
            });
        }

        if (!user || !user.verified) {
            return bot.sendMessage(chatId, "እባክዎ መጀመሪያ ቻናሎቹን ይቀላቀሉና Verify ያድርጉ!");
        }

        if (text.includes("አካውንት")) {
            const walletInfo = user.wallet ? user.wallet : "ገና አልተመዘገበም";
            const proofUrl = `https://t.me/${PROOF_CHANNEL.replace('@', '')}`;
            const opts = {
                reply_markup: {
                    inline_keyboard: [[{ text: "🧾 Proof Channel", url: proofUrl }]]
                }
            };
            return bot.sendMessage(chatId, `👤 ስም: ${firstName}\n💰 የብር መጠን: ${user.balance} ብር\n👛 Wallet አድራሻ: ${walletInfo}`, opts);
        }

        if (text.includes("Set Wallet")) {
            userStates[chatId] = 'WAITING_WALLET';
            return bot.sendMessage(chatId, "telebirr ወይም crypto wallet አድራሻዎን ያስገቡ:");
        }

        if (text.includes("ማውጣት")) {
            if (!user.wallet) return bot.sendMessage(chatId, "እባክዎ መጀመሪያ Wallet አድራሻ ያስገቡ። (Set Wallet የሚለውን ይጫኑ)");
            if (user.balance < 60) return bot.sendMessage(chatId, "ከ 60 ብር በታች ማውጣት አይችሉም። minimum withdraw 60 ብር ነው።");
            
            userStates[chatId] = 'WAITING_WITHDRAW';
            return bot.sendMessage(chatId, "ማውጣት የሚፈልጉትን የብር መጠን ያስገቡ:");
        }

        if (text.includes("Stats")) {
            const totalUsers = await User.countDocuments();
            return bot.sendPhoto(chatId, "12345.jpg", { 
                caption: `📊 ጠቅላላ ተጠቃሚዎች: ${totalUsers}\n💸 ጠቅላላ ወጪ: ${conf.totalWithdrawn} ብር` 
            });
        }

        if (text.includes("ግብዣ")) {
            const refLink = `https://t.me/${botUsername}?start=${chatId}`;
            return bot.sendPhoto(chatId, "12345.jpg", {
                caption: `Refferal link: \n${refLink}\n\nአንድ ሰው ሲጋብዙ ${conf.refReward} ብር ባላንስ ላይ ያገኛሉ (ቻናል join ብለው verify ሲያደርጉ)።\nበእርስዎ የገቡ ጠቅላላ ሰዎች: ${user.refs}`
            });
        }

        if (text.includes("Leaderboard")) {
            const topUsers = await User.find().sort({ balance: -1 }).limit(10);
            let lbText = "🏆 **የተጠቃሚዎች ደረጃ (Leaderboard)**\n\n";
            topUsers.forEach((u, i) => {
                lbText += `${i + 1}. ID: ${u.userId} — ${u.balance} ብር\n`;
            });
            return bot.sendMessage(chatId, lbText, { parse_mode: 'Markdown' });
        }
    }

    // State ሎጂኮች
    if (state === 'WAITING_WALLET') {
        user.wallet = text;
        await user.save();
        bot.sendMessage(chatId, "success: ዎሌትዎ ተመዝግቧል!");
        delete userStates[chatId];
    }
    else if (state === 'WAITING_WITHDRAW') {
        const amount = parseFloat(text);
        if (isNaN(amount) || amount <= 0) return bot.sendMessage(chatId, "እባክዎ ትክክለኛ የብር መጠን በቁጥር ያስገቡ።");
        if (amount > user.balance || amount < 60) return bot.sendMessage(chatId, "ትክክለኛ መጠን ያስገቡ (ከ 60 በላይ እና ካለዎት ባላንስ ያልበለጠ)");
        
        user.balance -= amount;
        await user.save();
        conf.totalWithdrawn += amount;
        await conf.save();

        const refLink = `https://t.me/${botUsername}?start=${chatId}`;
        const caption = `ID: ${chatId}\n\nAccount or wallet: ${user.wallet}\n\nAmount: ${amount}\n\nName: Hustler fx pay bot\n\nሁኔታ : checking\n\nRefferal link:\n${refLink}`;
        
        bot.sendPhoto(PROOF_CHANNEL, "12345.jpg", { caption: caption });
        bot.sendMessage(chatId, "ጥያቄዎ ወደ proof channel ተልኳል። ቦቱ እራሱ ልኮታል!");
        delete userStates[chatId];
    }
    
    // Admin Message States
    if (chatId === ADMIN_ID) {
        if (state === 'WAITING_BROADCAST') {
            const users = await User.find();
            let successCount = 0;
            // መልዕክቱ ለሁሉም ተጠቃሚዎች በግድ እና በአስተማማኝ ሁኔታ እንዲደርስ ማድረግ
            for (let u of users) {
                try {
                    await bot.sendMessage(u.userId, text);
                    successCount++;
                } catch (e) {
                    // ተጠቃሚው ቦቱን አግዶ ከሆነ ወይም የተሳሳተ ከሆነ ማለፍ
                }
            }
            bot.sendMessage(chatId, `መልዕክቱ ለሁሉም (${successCount} ተጠቃሚዎች) በግድ ተልኳል!`);
            delete userStates[chatId];
        }
        else if (state === 'WAITING_USER_ID_BALANCE') {
            userStates[chatId] = `WAITING_AMOUNT_BALANCE_${text}`;
            bot.sendMessage(chatId, "የብር መጠኑን ያስገቡ:");
        }
        else if (state.startsWith('WAITING_AMOUNT_BALANCE_')) {
            const uId = state.split('_')[3];
            const amount = parseFloat(text);
            const targetUser = await User.findOne({ userId: uId });
            if (targetUser) {
                targetUser.balance += amount;
                await targetUser.save();
                bot.sendMessage(chatId, `ለ ${uId} ${amount} ብር ተጨምሯል።`);
                bot.sendMessage(uId, `🎉 በአድሚን የተጨመረልዎ የባላንስ መጠን: ${amount} ብር`);
            } else {
                bot.sendMessage(chatId, "ተጠቃሚው አልተገኘም!");
            }
            delete userStates[chatId];
        }
        else if (state === 'WAITING_CHANNEL_ID') {
            userStates[chatId] = `WAITING_CHANNEL_LINK_${text}`;
            bot.sendMessage(chatId, "የቻናሉን ሊንክ ያስገቡ:");
        }
        else if (state.startsWith('WAITING_CHANNEL_LINK_')) {
            const chId = state.replace('WAITING_CHANNEL_LINK_', '');
            await Channel.create({ channelId: chId, link: text });
            bot.sendMessage(chatId, "ቻናሉ save ተደርጓል!");
            delete userStates[chatId];
        }
        else if (state === 'WAITING_REF_AMOUNT') {
            const amt = parseFloat(text);
            await Config.updateOne({ key: "main" }, { refReward: amt });
            bot.sendMessage(chatId, `refferal income ወደ ${amt} ተቀይሯል።`);
            delete userStates[chatId];
        }
        else if (state === 'WAITING_CHANNEL_POST') {
            const channels = await Channel.find();
            channels.forEach(ch => bot.sendMessage(ch.channelId, text).catch(()=>{}));
            bot.sendMessage(chatId, "መልዕክቱ ለቻናሎቹ ተልኳል!");
            delete userStates[chatId];
        }
    }
});

// Admin Command
bot.onText(/\/admin/, (msg) => {
    if (msg.chat.id !== ADMIN_ID) return;
    const opts = {
        reply_markup: {
            inline_keyboard: [
                [{ text: "📣 Broadcast", callback_data: "admin_broadcast" }],
                [{ text: "➕ add channel", callback_data: "admin_add_channel" }, { text: "➖ remove channel", callback_data: "admin_remove_channel" }],
                [{ text: "💰 Add Balance", callback_data: "admin_add_balance" }],
                [{ text: "💵 Ref Income", callback_data: "admin_ref_income" }, { text: "📝 Channel Post", callback_data: "admin_channel_post" }]
            ]
        }
    };
    bot.sendMessage(ADMIN_ID, "Admin Panel", opts);
});

// Dummy Web Server
const PORT = process.env.PORT || 3000;
const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('Hustler fx pay bot is successfully running and active!\n');
});

server.listen(PORT, '0.0.0.0', () => {
    console.log(`Bot Dummy server is listening on port ${PORT}`);
});

console.log("Hustler fx pay bot is running and successfully started...");
