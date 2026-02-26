const TelegramBot = require("node-telegram-bot-api");
const axios = require("axios");
const fs = require("fs");
const archiver = require("archiver");
const path = require("path");

// ضع التوكن هنا
const token = "8271077871:AAHjPXCuM8sga1kYvTbJu7vTg--ABzqqi20"; // غير هذا بتوكنك
const bot = new TelegramBot(token, { polling: true });

// APIs
const MODRINTH_SEARCH = "https://api.modrinth.com/v2/search";
const MODRINTH_PROJECT = "https://api.modrinth.com/v2/project";
const CURSEFORGE_SEARCH = "https://api.curseforge.com/v1/mods/search";

// مفتاح CurseForge (سجل واحصل على مفتاح من https://console.curseforge.com/)
const CURSEFORGE_API_KEY = "$2a$10$52D//UIUQPxaHSHtt4eGOuabw6USAJyDdO8cAOUjkM6w2Up/ajGf6"; // ضع مفتاحك هنا

let lastZip = "modpack.zip";

// قاموس تصحيح أسماء المودات الشهيرة
const modNameFixes = {
    "applied": "applied-energistics-2",
    "ae2": "applied-energistics-2",
    "mekanism": "mekanism",
    "thermal": "thermal-foundation",
    "tinkers": "tinkers-construct",
    "jei": "jei",
    "sodium": "sodium",
    "create": "create",
    "blood": "blood-magic",
    "botania": "botania",
    "thaumcraft": "thaumcraft",
    "twilight": "twilight-forest",
    "rftools": "rftools-base",
    "projecte": "projecte",
    "refined": "refined-storage",
    "extra": "extra-utilities"
};

// دالة لتحسين اسم المود للبحث
function fixModName(modName) {
    const lowerName = modName.toLowerCase();
    for (let [key, value] of Object.entries(modNameFixes)) {
        if (lowerName.includes(key)) {
            return value;
        }
    }
    return modName;
}

bot.on("message", async (msg) => {
    const chatId = msg.chat.id;
    const text = msg.text;

    if (text === "تم" || text.toLowerCase() === "zip") {
        if (fs.existsSync(lastZip)) {
            return bot.sendDocument(chatId, lastZip, {}, {
                filename: "modpack.zip",
                caption: "📦 هنا التجميعة طلبتها"
            });
        } else {
            return bot.sendMessage(chatId, "❌ ماكو تجميعة جاهزة، استعمل أمر /mods أولاً");
        }
    }

    if (text === "/start") {
        return bot.sendMessage(chatId, 
`اهلاً بك في بوت تجميع المودات المتطور!

استخدم الأمر:
/mods <loader> <version> <mod1> <mod2> ...

مثال:
/mods forge 1.20.1 ae2 mekanism jei create

🔍 يبحث في: Modrinth + CurseForge
📦 بعد التحميل اكتب "تم" لأرسل الملف`);
    }

    if (!text.startsWith("/mods")) return;

    const args = text.split(" ");
    if (args.length < 4) {
        return bot.sendMessage(chatId, "❌ الصيغة: /mods forge 1.20.1 ae2 mekanism jei");
    }

    const loader = args[1].toLowerCase();
    const version = args[2];
    const mods = args.slice(3);

    const statusMsg = await bot.sendMessage(chatId, 
`🔍 جاري البحث في Modrinth و CurseForge...
🧩 Loader: ${loader}
📦 Version: ${version}
📋 المودات: ${mods.join(", ")}`);

    const modsFolder = `mods_${chatId}_${Date.now()}`;
    
    if (fs.existsSync(modsFolder)) {
        fs.rmSync(modsFolder, { recursive: true, force: true });
    }
    fs.mkdirSync(modsFolder, { recursive: true });

    let successCount = 0;
    let failCount = 0;

    for (let mod of mods) {
        let fixedModName = fixModName(mod);
        let found = false;
        
        await bot.sendMessage(chatId, `🔎 أبحث عن: ${mod}...`);

        // محاولة 1: البحث في Modrinth
        try {
            const search = await axios.get(MODRINTH_SEARCH, {
                params: { 
                    query: fixedModName, 
                    limit: 5,
                    facets: JSON.stringify([
                        ["project_type:mod"]
                    ])
                }
            });

            if (search.data.hits && search.data.hits.length > 0) {
                // جرب نلاقي نسخة مناسبة
                for (const hit of search.data.hits) {
                    try {
                        const versions = await axios.get(`${MODRINTH_PROJECT}/${hit.project_id}/version`, {
                            params: {
                                loaders: JSON.stringify([loader]),
                                game_versions: JSON.stringify([version])
                            }
                        });

                        if (versions.data && versions.data.length > 0) {
                            const fileUrl = versions.data[0].files[0].url;
                            const fileName = versions.data[0].files[0].filename;

                            const fileResponse = await axios({
                                method: 'get',
                                url: fileUrl,
                                responseType: 'stream'
                            });

                            const filePath = path.join(modsFolder, fileName);
                            const writer = fs.createWriteStream(filePath);

                            fileResponse.data.pipe(writer);

                            await new Promise((resolve, reject) => {
                                writer.on('finish', resolve);
                                writer.on('error', reject);
                            });

                            await bot.sendMessage(chatId, `✅ [Modrinth] تم تحميل: ${mod} (${fileName})`);
                            found = true;
                            successCount++;
                            break;
                        }
                    } catch (err) {
                        continue;
                    }
                }
            }
        } catch (err) {
            console.log(`خطأ في Modrinth لـ ${mod}:`, err.message);
        }

        // محاولة 2: البحث في CurseForge (إذا ما انوجد في Modrinth)
        if (!found && CURSEFORGE_API_KEY && CURSEFORGE_API_KEY !== "$2a$10$VlW5pNkQmRdXnYzAbCdEfGhIjKlMnOpQrStUvWxYz") {
            try {
                const cfSearch = await axios.get(CURSEFORGE_SEARCH, {
                    headers: { "x-api-key": CURSEFORGE_API_KEY },
                    params: {
                        gameId: 432,
                        searchFilter: fixedModName,
                        classId: 6, // Mods
                        pageSize: 10
                    }
                });

                if (cfSearch.data.data && cfSearch.data.data.length > 0) {
                    // جرب نلاقي نسخة مناسبة
                    for (const cfMod of cfSearch.data.data) {
                        try {
                            const filesUrl = `https://api.curseforge.com/v1/mods/${cfMod.id}/files`;
                            const files = await axios.get(filesUrl, {
                                headers: { "x-api-key": CURSEFORGE_API_KEY },
                                params: {
                                    gameVersion: version,
                                    modLoaderType: loader === "forge" ? 1 : (loader === "fabric" ? 4 : null),
                                    pageSize: 1
                                }
                            });

                            if (files.data.data && files.data.data.length > 0) {
                                const fileInfo = files.data.data[0];
                                if (fileInfo.downloadUrl) {
                                    const fileResponse = await axios({
                                        method: 'get',
                                        url: fileInfo.downloadUrl,
                                        responseType: 'stream'
                                    });

                                    const fileName = fileInfo.fileName || `${mod}.jar`;
                                    const filePath = path.join(modsFolder, fileName);
                                    const writer = fs.createWriteStream(filePath);

                                    fileResponse.data.pipe(writer);

                                    await new Promise((resolve, reject) => {
                                        writer.on('finish', resolve);
                                        writer.on('error', reject);
                                    });

                                    await bot.sendMessage(chatId, `✅ [CurseForge] تم تحميل: ${mod} (${fileName})`);
                                    found = true;
                                    successCount++;
                                    break;
                                }
                            }
                        } catch (err) {
                            continue;
                        }
                    }
                }
            } catch (err) {
                console.log(`خطأ في CurseForge لـ ${mod}:`, err.message);
            }
        }

        if (!found) {
            await bot.sendMessage(chatId, `❌ ما لقيت مود: ${mod} حتى بعد تصحيح الاسم`);
            failCount++;
        }
    }

    // إنشاء ملف ZIP
    const output = fs.createWriteStream(lastZip);
    const archive = archiver("zip", { zlib: { level: 9 } });

    output.on("close", async () => {
        const size = (archive.pointer() / 1024 / 1024).toFixed(2);
        await bot.sendMessage(chatId, 
`✅ خلصت التجميعة!
📊 نجح: ${successCount} | فشل: ${failCount}
📦 حجم الملف: ${size} MB
📝 اكتب (تم) لاستلام الملف`);

        if (fs.existsSync(modsFolder)) {
            fs.rmSync(modsFolder, { recursive: true, force: true });
        }
    });

    archive.on("error", (err) => {
        console.log("خطأ في الضغط:", err);
        bot.sendMessage(chatId, "❌ حدث خطأ أثناء الضغط");
    });

    archive.pipe(output);
    archive.directory(modsFolder, false);
    await archive.finalize();
});

bot.on("polling_error", (error) => {
    console.log("خطأ:", error.message);
});

console.log("✅ البوت المتطور شغال... بيدعم Modrinth و CurseForge");
