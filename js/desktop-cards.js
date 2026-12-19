/* ==================== 桌面端两侧信息卡 ====================
   只在宽屏桌面首页出现，由 js/page-scroll-guard.js 末尾的加载门卫在首屏空闲后
   按需加载（连同 css/desktop-cards.css）。不写进 index.html，也不往 script.js 里塞：

   - 首屏 HTML 不增加任何节点，也不增加阻塞请求；
   - 手机首页（≤720px）只挂载文章列表前的天气摘要卡，不创建桌面左右栏；
     721–1499px 的中间窄屏不下载本文件，导航切到别的视图时整块由 CSS 收起；
   - 天气：每次打开/回到页面都请求一次最新数据（Open-Meteo 无密钥、无跨域问题），
     localStorage 里的上次结果只用于先画出旧值、断网兜底，绝不拦截网络请求；
     页面开着时每 10 分钟自动再刷新一次，手动刷新按钮随时可用。
   - 位置：每次打开都重新请求定位。主链 GeoCN（`ipv4.netart.cn` → `ip.netart.cn`，与本地
      GeoCN.mmdb 同库，含区县，显示到区县如 辽宁 · 营口 · 鲅鱼圈）；坐标：同地点沿用上次
      坐标（含 GPS），首次 / 换城市才用 Photon 查区县中心 → 市中心（全程只查 OSM，不借用
      别的 IP 库坐标）。GeoCN 全挂：有上次位置就保留；无则请求浏览器精确定位（拒绝 / 超时 /
      不可用才显示「点此选择位置」+ 重试，绝不默认沈阳）。结果存 annie-weather-auto-v6；
      天气快照存 annie-weather-v3，超过 2 小时不展示。手动刷新取消在途请求立刻重发，底栏用抓取时刻。
     点地点面板可浏览器精确定位（geolocation + 反查）或搜城市（Open-Meteo geocoding，
     合并「补市字 / 原名」按城市等级排序）；手动或精确定位会记住，点「自动定位」
     可恢复并强制重新识别。

   卡片分工：
     左栏  天气（Open-Meteo；地点可换、每次访问实时请求）+ 欢迎卡（无菜单）
           + 最近折腾（≥920px 高的窗口才由 CSS 显示，取 BLOG_TWEAKS 前两条）
     右栏  最近更新 + 今日一句 + 小站一览 + 标签（≥1000px 高才显示）
   二级菜单：即全站右键菜单（js/context-menu.js 负责面板 / 键盘 / 夹边），本文件
     通过 window.AnnieDesktopCards.buildContextMenu(card, target) 按卡片提供专属动作
     （刷新、复制、换位置、换一句、打开归档/标签页等）；不再输出三点按钮。
   今日一句：36 条公版古诗文；每 36 天周期用固定种子重新洗牌、相邻周期交界不重复，
     每天一条且 36 天内不重复；每条带两句话小注与两个关键词；菜单「换一句」可在
     当期内往后轮换（localStorage 记当日 offset，换日归零）。
   尺寸：由 CSS 用容器查询按侧栏实际宽度分档（<250 / ≥250），宽度 178~280px；
     这里不计算像素。

   改常量的地方都在下面：定位接口 / 默认位置 / 句子都在顶部。
   ========================================================================== */
(function () {
    'use strict';

    var WEATHER_CACHE_KEY = 'annie-weather-v3';
    var PLACE_STORE_KEY = 'annie-weather-place-v1';
    var AUTO_STORE_KEY = 'annie-weather-auto-v6';
    /* GeoCN 唯一 IP 定位来源（ipv4 入口优先，两个入口同一离线库，与本地 GeoCN.mmdb 同源）。
       不再接入 ip.sb / ipinfo / DB-IP 等备用库：它们对同一出口会给出不同城市。 */
    var GEOCN_URLS = ['https://ipv4.netart.cn/', 'https://ip.netart.cn/'];
    var PHOTON_URL = 'https://photon.komoot.io/api/';
    var REVERSE_GEO_URL = 'https://api.bigdatacloud.net/data/reverse-geocode-client?localityLanguage=zh-Hans';
    var GEOCODE_URL = 'https://geocoding-api.open-meteo.com/v1/search';
    /* Open-Meteo 的 current 约 15 分钟更新一次；页面开着时 10 分钟拉一次足够新 */
    var WEATHER_REFRESH = 10 * 60 * 1000;
    var WEATHER_RETRY = 3 * 60 * 1000;
    var WEATHER_TIMEOUT = 8000;
    /* 打开页面时只复用 2 小时内的上次天气快照（请求还没回来时占位）；
       更旧的快照不显示，避免不同浏览器拿不同时段的旧数据互相打架 */
    var WEATHER_SNAPSHOT_TTL = 2 * 60 * 60 * 1000;
    var WEATHER_ENDPOINT = 'https://api.open-meteo.com/v1/forecast';

    /* 36 条公版古诗文，按日期轮换；每个 36 天周期用固定种子重新洗牌，
       相邻周期的交界再调一次，保证每天换一句且 36 天内不重复。
       同一天点菜单「换一句」会在本周期内往后走一句，换日自动归零。 */
    var QUOTES = [
        { text: '岁月不居，时节如流。', source: '孔融《论盛孝章书》', note: '时间像流水，不会为谁停下。想见的人、想做的事，别总留到以后。', keys: ['时间', '珍惜'] },
        { text: '博观而约取，厚积而薄发。', source: '苏轼《稼说送张琥》', note: '先广泛地看，再挑真正值得的留下；积累要厚，表达要克制。', keys: ['阅读', '积累'] },
        { text: '路漫漫其修远兮，吾将上下而求索。', source: '屈原《离骚》', note: '前路很长，但每一次寻找都算数；别因为远，就不出发。', keys: ['求索', '远路'] },
        { text: '纸上得来终觉浅，绝知此事要躬行。', source: '陆游《冬夜读书示子聿》', note: '看会了不算会，动手做过才算；把知道的变成做到的。', keys: ['躬行', '实践'] },
        { text: '行到水穷处，坐看云起时。', source: '王维《终南别业》', note: '走到看似无路的地方，也不妨坐下来看看云；转机常在松弛之后。', keys: ['从容', '转机'] },
        { text: '山重水复疑无路，柳暗花明又一村。', source: '陆游《游山西村》', note: '以为走到尽头时，不妨再往前拐个弯；很多答案藏在下一步。', keys: ['坚持', '希望'] },
        { text: '不积跬步，无以至千里。', source: '荀子《劝学》', note: '今天只走一小步，也比原地踏步近一点；远方由无数个当下组成。', keys: ['积累', '当下'] },
        { text: '知者不惑，仁者不忧，勇者不惧。', source: '《论语·子罕》', note: '想明白、存善意、敢行动，心就稳了；智慧、仁爱与勇气缺一不可。', keys: ['智慧', '勇气'] },
        { text: '长风破浪会有时，直挂云帆济沧海。', source: '李白《行路难》', note: '先相信风会来，再把帆挂好；等待时机，也要准备好自己。', keys: ['信念', '远航'] },
        { text: '问渠那得清如许？为有源头活水来。', source: '朱熹《观书有感》', note: '想让心保持清澈，就得持续读点新东西；源头活水，是不断输入。', keys: ['阅读', '更新'] },
        { text: '竹杖芒鞋轻胜马，谁怕？一蓑烟雨任平生。', source: '苏轼《定风波》', note: '行囊轻一点，风雨来时就从容一点；苏轼写的是雨，也是心境。', keys: ['从容', '风雨'] },
        { text: '日日行，不怕千万里；常常做，不怕千万事。', source: '《格言联璧》', note: '把大目标拆成今天能做的一小件；不怕慢，只怕停。', keys: ['行动', '日常'] },
        { text: '学而不思则罔，思而不学则殆。', source: '《论语·为政》', note: '只输入不消化会迷路，只空想不读书也会枯竭；读和想交替着来。', keys: ['学习', '思考'] },
        { text: '温故而知新，可以为师矣。', source: '《论语·为政》', note: '旧内容重新翻一遍，常能读出当时没注意的意思；重读不是重复。', keys: ['重读', '新知'] },
        { text: '三人行，必有我师焉。', source: '《论语·述而》', note: '身边每个人都有值得学的一小块；把姿态放低，处处都是课堂。', keys: ['谦逊', '学习'] },
        { text: '千里之行，始于足下。', source: '老子《道德经》', note: '再远的事也要落到今天这一步；先迈出去，路才会在脚下出现。', keys: ['开始', '行动'] },
        { text: '合抱之木，生于毫末；九层之台，起于累土。', source: '老子《道德经》', note: '大树和高台都从很小的地方开始；别小看每天那一点积累。', keys: ['积累', '微小'] },
        { text: '知之者不如好之者，好之者不如乐之者。', source: '《论语·雍也》', note: '明白该做，不如喜欢做；喜欢做，又不如能从中找到乐趣。', keys: ['兴趣', '热爱'] },
        { text: '工欲善其事，必先利其器。', source: '《论语·卫灵公》', note: '动手之前先把工具和流程理顺；准备到位，事情就顺了一半。', keys: ['准备', '方法'] },
        { text: '逝者如斯夫，不舍昼夜。', source: '《论语·子罕》', note: '时间像河水一样不停向前；与其感叹，不如把眼前这一小段用好。', keys: ['时间', '当下'] },
        { text: '天行健，君子以自强不息。', source: '《周易·乾》', note: '日子不会停下来等谁；能做的是一天比一天更稳一点，而不是更急。', keys: ['自强', '节奏'] },
        { text: '地势坤，君子以厚德载物。', source: '《周易·坤》', note: '真正能托住事情的，往往是宽厚与耐心，而不是一时的锋芒。', keys: ['宽厚', '耐心'] },
        { text: '穷则变，变则通，通则久。', source: '《周易·系辞下》', note: '走到窄处就该换个方法；愿意变通，路才会重新长出来。', keys: ['变通', '出路'] },
        { text: '苟日新，日日新，又日新。', source: '《礼记·大学》', note: '每天更新一点点，久了就是另一个自己；别等某个大日子才开始。', keys: ['更新', '日课'] },
        { text: '凡事预则立，不预则废。', source: '《礼记·中庸》', note: '提前想一步，事情才站得住；准备本身就是完成的一半。', keys: ['准备', '远见'] },
        { text: '玉不琢，不成器；人不学，不知道。', source: '《礼记·学记》', note: '好材料也要经过打磨；学习就是一点点把自己雕清楚的过程。', keys: ['打磨', '学习'] },
        { text: '独学而无友，则孤陋而寡闻。', source: '《礼记·学记》', note: '一个人闷头学容易越学越窄；找同路的人聊一聊，盲区会自己露出来。', keys: ['交流', '同伴'] },
        { text: '学然后知不足，教然后知困。', source: '《礼记·学记》', note: '越学越知道自己缺什么；试着讲给别人听，卡住处就是还没懂的地方。', keys: ['学习', '教学'] },
        { text: '锲而不舍，金石可镂。', source: '荀子《劝学》', note: '慢慢刻、不停手，硬石头也会留下痕迹；持续比爆发更难，也更有用。', keys: ['坚持', '持续'] },
        { text: '青，取之于蓝，而青于蓝。', source: '荀子《劝学》', note: '后来者不必输给来处；站在前人肩上，本来就该看得更远一点。', keys: ['成长', '传承'] },
        { text: '吾生也有涯，而知也无涯。', source: '庄子《养生主》', note: '知识没有尽头，人的精力却有限；挑真正想弄明白的事，认真花时间。', keys: ['求知', '取舍'] },
        { text: '海内存知己，天涯若比邻。', source: '王勃《送杜少府之任蜀州》', note: '真正合得来的朋友，不靠距离维持；隔着很远，也能一句话就接上。', keys: ['友情', '知己'] },
        { text: '会当凌绝顶，一览众山小。', source: '杜甫《望岳》', note: '站得高一点，许多纠结会自然变小；先把自己带到更好的位置。', keys: ['视野', '攀登'] },
        { text: '沉舟侧畔千帆过，病树前头万木春。', source: '刘禹锡《酬乐天扬州初逢席上见赠》', note: '旧的总会过去，新的照常生长；低谷里也别急着给以后下结论。', keys: ['低谷', '新生'] },
        { text: '千淘万漉虽辛苦，吹尽狂沙始到金。', source: '刘禹锡《浪淘沙九首·其八》', note: '反复筛选很累，但去掉浮沙之后，留下的才是真正有用的东西。', keys: ['筛选', '真金'] },
        { text: '不畏浮云遮望眼，自缘身在最高层。', source: '王安石《登飞来峰》', note: '眼前被挡住时，先别急着抱怨；换个高度和角度，很多事就清楚了。', keys: ['格局', '远见'] },
    ];

    var WEATHER_CODES = {
        0: ['晴', 'clear'],
        1: ['大部晴朗', 'partly'],
        2: ['多云', 'partly'],
        3: ['阴', 'cloudy'],
        45: ['有雾', 'fog'],
        48: ['雾凇', 'fog'],
        51: ['小毛毛雨', 'rain'],
        53: ['毛毛雨', 'rain'],
        55: ['浓毛毛雨', 'rain'],
        56: ['冻毛毛雨', 'rain'],
        57: ['冻毛毛雨', 'rain'],
        61: ['小雨', 'rain'],
        63: ['中雨', 'rain'],
        65: ['大雨', 'rain'],
        66: ['冻雨', 'rain'],
        67: ['冻雨', 'rain'],
        71: ['小雪', 'snow'],
        73: ['中雪', 'snow'],
        75: ['大雪', 'snow'],
        77: ['雪粒', 'snow'],
        80: ['小阵雨', 'rain'],
        81: ['阵雨', 'rain'],
        82: ['强阵雨', 'rain'],
        85: ['小阵雪', 'snow'],
        86: ['阵雪', 'snow'],
        95: ['雷阵雨', 'thunder'],
        96: ['雷雨伴冰雹', 'thunder'],
        99: ['雷雨伴冰雹', 'thunder'],
    };

    var WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

    var mounted = false;
    var leftRail = null;
    var rightRail = null;
    var weatherCard = null;
    var weatherBody = null;
    var weatherStatusEl = null;
    var weatherRefreshBtn = null;
    var placeTextEl = null;
    var locateBtn = null;
    var locPanel = null;
    var locCurrentEl = null;
    var locMsgEl = null;
    var locResultsEl = null;
    var locSearchInput = null;
    var welcomeDateEl = null;
    var welcomeGreetingEl = null;

    var prefs = { mode: 'auto', saved: null, lastAuto: null };
    var currentPlace = null;
    var locFailed = false;
    var locPanelOpen = false;
    var locSearchSeq = 0;
    var weatherData = null;
    var weatherFetchedAt = 0;
    var weatherLoading = false;
    var weatherRequestSeq = 0;
    var weatherAbort = null;
    var weatherRefreshTimer = 0;
    var clockTimer = 0;
    var viewportRaf = 0;
    var autoSeq = 0;
    var cachedPostsCount = 0;
    var cachedTagStats = [];
    var cachedTweaks = [];
    var cachedLatest = null;
    var cachedLatestHref = '';
    var currentQuote = null;
    var QUOTE_SHIFT_KEY = 'annie-quote-shift-v1';

    /* ==================== 工具 ==================== */
    function esc(value) {
        return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
        });
    }

    function pad2(num) {
        return num < 10 ? '0' + num : String(num);
    }

    function isFiniteNumber(value) {
        return typeof value === 'number' && isFinite(value);
    }

    function baseUrl() {
        /* 样式表是加载门卫先插进来的；按它的地址反推站点根，
           这样文章页 / 子路径 / file:// 打开都不会拼错。 */
        var styleLink = document.querySelector('link[data-desktop-cards-style]');
        if (styleLink && styleLink.href) {
            return styleLink.href.replace(/css\/desktop-cards\.css(?:\?.*)?$/, '');
        }
        return new URL('./', window.location.href).href;
    }

    /* ==================== 位置：网络 / 精确定位 / 搜索 ==================== */
    function validCoords(lat, lon) {
        return isFiniteNumber(lat) && isFiniteNumber(lon)
            && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
    }

    function shortRegion(name) {
        return String(name || '').trim()
            .replace(/(维吾尔自治区|壮族自治区|回族自治区|特别行政区|自治区|省|市)$/, '');
    }

    function shortCity(name) {
        return String(name || '').trim().replace(/(市|地区|盟)$/, '');
    }

    function shortDistrict(name) {
        var value = String(name || '').trim();
        if (!value) return '';
        /* 自治县 / 自治旗保留全称，别把民族名截掉一半 */
        if (/自治(县|旗)$/.test(value)) return value;
        return value.replace(/(新区|矿区|林区|特区|区|县|市|旗)$/, '');
    }

    function joinCnPlace(region, city, locality) {
        var r = shortRegion(region);
        var c = shortCity(city).replace(/^(省|自治区)?直辖(县级)?行政区划$/, '');
        var d = shortDistrict(locality);
        if (!r) return [c, d && d !== c ? d : ''].filter(Boolean).join(' · ');
        if (!c) return r;
        if (!d || d === c) return r + ' · ' + c;
        if (c === r) return r + ' · ' + d;
        return r + ' · ' + c + ' · ' + d;
    }

    function sourceLabel(source) {
        if (source === 'ip') return '网络定位';
        if (source === 'gps') return '精确定位';
        if (source === 'manual') return '手动选择';
        if (source === 'default') return '默认位置';
        return '';
    }

    function fetchJson(url, timeoutMs) {
        return new Promise(function (resolve, reject) {
            var controller = typeof AbortController === 'function' ? new AbortController() : null;
            var settled = false;
            var timer = window.setTimeout(function () {
                if (settled) return;
                settled = true;
                if (controller) controller.abort();
                reject(new Error('请求超时'));
            }, timeoutMs || 5000);
            fetch(url, {
                method: 'GET',
                mode: 'cors',
                credentials: 'omit',
                cache: 'no-store',
                headers: { Accept: 'application/json' },
                signal: controller ? controller.signal : undefined,
            }).then(function (response) {
                if (!response.ok) throw new Error('接口返回 ' + response.status);
                return response.json();
            }).then(function (json) {
                if (settled) return;
                settled = true;
                window.clearTimeout(timer);
                resolve(json);
            }, function (error) {
                if (settled) return;
                settled = true;
                window.clearTimeout(timer);
                reject(error);
            });
        });
    }

    function copyCardText(text, okMessage) {
        if (!text) return false;
        if (typeof window.copyToClipboard === 'function') {
            window.copyToClipboard(text, okMessage || '已复制');
            return true;
        }
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(text).catch(function () {});
            return true;
        }
        return false;
    }

    function tagStatsOf(posts) {
        var counts = {};
        posts.forEach(function (post) {
            if (!Array.isArray(post.tags)) return;
            post.tags.forEach(function (tag) {
                var key = String(tag == null ? '' : tag).trim();
                if (!key) return;
                counts[key] = (counts[key] || 0) + 1;
            });
        });
        return Object.keys(counts)
            .filter(function (name) { return counts[name] >= 2; })
            .map(function (name) { return { name: name, count: counts[name] }; })
            .sort(function (a, b) {
                return b.count - a.count || a.name.localeCompare(b.name, 'zh-CN');
            });
    }

    function normalizePlace(raw, fallbackSource) {
        if (!raw) return null;
        var lat = Number(raw.latitude);
        var lon = Number(raw.longitude);
        var name = String(raw.name == null ? '' : raw.name).trim().slice(0, 30);
        if (!name || !validCoords(lat, lon)) return null;
        return {
            name: name,
            latitude: lat,
            longitude: lon,
            key: String(raw.key || ('x:' + lat.toFixed(3) + ',' + lon.toFixed(3))),
            source: raw.source || fallbackSource || 'manual',
        };
    }

    function readPlacePrefs() {
        try {
            var raw = JSON.parse(localStorage.getItem(PLACE_STORE_KEY) || 'null');
            if (!raw || typeof raw !== 'object') return { mode: 'auto', saved: null, lastAuto: null };
            var mode = (raw.mode === 'manual' || raw.mode === 'gps') ? raw.mode : 'auto';
            return {
                mode: mode,
                saved: normalizePlace(raw.saved, mode),
                lastAuto: normalizePlace(raw.lastAuto, 'ip'),
            };
        } catch (error) {
            return { mode: 'auto', saved: null, lastAuto: null };
        }
    }

    function writePlacePrefs(next) {
        prefs = next;
        try { localStorage.setItem(PLACE_STORE_KEY, JSON.stringify(next)); } catch (error) {}
    }

    /* 上次自动定位结果（place + ip + 时间）：只用于「本次打开先显示上次位置和天气」
       以及全部来源失败时兜底。每次打开仍会重新请求定位，成功后覆盖这里。
       手动定位 / 精确定位存在 annie-weather-place-v1，不进这里。 */
    function readAutoCache() {
        try {
            var raw = JSON.parse(localStorage.getItem(AUTO_STORE_KEY) || 'null');
            if (!raw || typeof raw !== 'object') return null;
            var place = normalizePlace(raw.place, 'ip');
            if (!place) return null;
            return {
                ts: isFiniteNumber(raw.ts) ? raw.ts : 0,
                ip: typeof raw.ip === 'string' ? raw.ip : '',
                place: place,
            };
        } catch (error) {
            return null;
        }
    }

    function writeAutoCache(place, ip) {
        if (!place) return;
        try {
            localStorage.setItem(AUTO_STORE_KEY, JSON.stringify({
                ts: Date.now(),
                ip: ip || '',
                place: place,
            }));
            /* 旧版本缓存（v3：误显示大连；v2：误显示营口）清掉，避免下次打开先闪旧城市 */
            try {
                localStorage.removeItem('annie-weather-auto-v5');
                localStorage.removeItem('annie-weather-auto-v4');
                localStorage.removeItem('annie-weather-auto-v3');
                localStorage.removeItem('annie-weather-auto-v2');
            } catch (ignore) {}
        } catch (error) {}
    }

    /* 同名（精确到区县）才沿用旧坐标，避免同名地点每次换坐标把天气缓存冲掉 */
    function sameAutoPlace(a, b) {
        return !!(a && b && String(a.name || '') === String(b.name || ''));
    }

    /* ==================== 自动定位来源链 ====================
       只走 GeoCN（ipv4.netart.cn → ip.netart.cn，同一个离线库、与本地 GeoCN.mmdb 同源，
       返回访客 IP + 省 / 市 / 区县全称，CORS *、无需 key）。GeoCN 有区县就显示到区县。
       坐标：GeoCN 只给行政区名，不含经纬度 —— 同名地点沿用上次坐标（含 GPS），
       首次 / 换城市用 Photon 查区县中心 → 市中心（全程只查 OSM，不借用别的 IP 库坐标）。
       GeoCN 或 Photon 失败即定位失败：上层有上次位置就保留，没有才请求浏览器精确定位。 */
    function resultFromCoords(name, lat, lon) {
        if (!name || !validCoords(lat, lon)) throw new Error('定位结果无效');
        return {
            name: String(name).slice(0, 30),
            latitude: lat,
            longitude: lon,
            key: 'ip:' + lat.toFixed(3) + ',' + lon.toFixed(3),
            source: 'ip',
        };
    }

    function geocodeByPhoton(queries) {
        return new Promise(function (resolve, reject) {
            var index = 0;
            function tryNext() {
                if (index >= queries.length) {
                    reject(new Error('坐标查询失败'));
                    return;
                }
                var query = queries[index++];
                var params = new URLSearchParams({ q: query.text, limit: '8' });
                if (validCoords(query.lat, query.lon)) {
                    params.set('lat', String(query.lat));
                    params.set('lon', String(query.lon));
                }
                fetchJson(PHOTON_URL + '?' + params.toString(), 6000).then(function (data) {
                    var features = data && Array.isArray(data.features) ? data.features : [];
                    for (var i = 0; i < features.length; i++) {
                        var item = features[i];
                        var props = item && item.properties ? item.properties : {};
                        var coords = item.geometry && item.geometry.coordinates;
                        var lon = Number(coords && coords[0]);
                        var lat = Number(coords && coords[1]);
                        if (!validCoords(lat, lon)) continue;
                        if (query.accept && !query.accept(props)) continue;
                        resolve({ latitude: lat, longitude: lon });
                        return;
                    }
                    tryNext();
                }).catch(tryNext);
            }
            tryNext();
        });
    }

    /* 省份 / 城市 / 区县中文名 → 坐标：先查区县中心，失败再退市中心；全程只用 Photon。
       Photon 对中国行政区常返回拼音 / 英文（如 Liaoning Province / Yingkou / Bayuquan），
       中文字段才严格比对省市区；英文结果改认 OSM 的行政区划关系与 admin_level，
       不能再拿英文名和中文名直接比较，否则正确结果会被全部过滤掉。 */
    function geocodeGeoParts(parts) {
        var provKey = shortRegion(parts.province);
        var cityKey = shortCity(parts.city);
        var district = parts.district || '';
        function hasCnText(value) {
            return /[一-龥]/.test(String(value || ''));
        }
        function cnCountry(props) {
            var code = String(props.countrycode || '').toUpperCase();
            var country = String(props.country || '');
            if (code) return code === 'CN';
            return !country || country === '中国' || country === 'China';
        }
        function sameProvince(props) {
            if (!provKey || !props.state || !hasCnText(props.state)) return true;
            return shortRegion(props.state) === provKey;
        }
        function sameCity(props) {
            if (!cityKey || !props.city || !hasCnText(props.city)) return true;
            return shortCity(props.city) === cityKey;
        }
        function adminLevel(props) {
            return Number(props.extra && props.extra.admin_level) || 0;
        }
        function isAdminFeature(props, kind) {
            if (!cnCountry(props)) return false;
            var type = String(props.type || '');
            var osmValue = String(props.osm_value || '');
            var level = adminLevel(props);
            var adminShape = props.osm_type === 'R' || String(props.osm_key || '') === 'place';
            if (!adminShape) return false;
            if (kind === 'district') {
                return (type === 'district' || type === 'county' || osmValue === 'district' || osmValue === 'county')
                    && (!level || (level >= 6 && level <= 8));
            }
            return (type === 'city' || osmValue === 'city') && (!level || (level >= 4 && level <= 6));
        }
        var queries = [];
        if (district) {
            var districtBare = district.replace(/(区|县|市|旗)$/, '');
            queries.push({
                text: district,
                accept: function (props) {
                    if (!sameProvince(props) || !sameCity(props)) return false;
                    var pname = String(props.name || '');
                    var exactName = pname === district || (!!districtBare && pname === districtBare);
                    return (exactName && cnCountry(props)) || isAdminFeature(props, 'district');
                },
            });
        }
        if (parts.city) {
            var bareCity = parts.city.replace(/市$/, '');
            var cityAccept = function (props) {
                if (!sameProvince(props) || !sameCity(props)) return false;
                var pname = String(props.name || '');
                var exactName = pname === parts.city || (!!bareCity && pname === bareCity);
                return (exactName && cnCountry(props)) || isAdminFeature(props, 'city');
            };
            queries.push({ text: parts.city, accept: cityAccept });
            if (bareCity && bareCity !== parts.city) {
                queries.push({ text: bareCity, accept: cityAccept });
            }
        }
        return geocodeByPhoton(queries);
    }

    /* GeoCN 两个同库入口并行请求：任一成功即返回，避免单个入口抖动拖垮整次定位 */
    function fetchGeoCNRaw() {
        return new Promise(function (resolve, reject) {
            var pending = GEOCN_URLS.length;
            var settled = false;
            var lastError = null;
            GEOCN_URLS.forEach(function (url) {
                fetchJson(url, 6000).then(function (data) {
                    if (!data || !data.ip) throw new Error('GeoCN 无结果');
                    if (settled) return;
                    settled = true;
                    resolve(data);
                }).catch(function (error) {
                    lastError = error;
                    pending -= 1;
                    if (!settled && pending === 0) {
                        settled = true;
                        reject(lastError || new Error('GeoCN 不可用'));
                    }
                });
            });
        });
    }

    function fetchGeoCNPlace(lastPlace) {
        return fetchGeoCNRaw().then(function (data) {
            var cc = data.country && data.country.code ? String(data.country.code).toUpperCase() : '';
            if (cc && cc !== 'CN') throw new Error('GeoCN 仅覆盖中国大陆');
            var div = data.geo_cn && data.geo_cn.division ? data.geo_cn.division : null;
            var full = div && Array.isArray(div.full) ? div.full : [];
            var short = div && Array.isArray(div.short) ? div.short : [];
            var parts = {
                province: String(full[0] || short[0] || data.subdivision || '').trim(),
                city: String(full[1] || short[1] || data.city || '').trim(),
                district: String(full[2] || short[2] || data.area || '').trim(),
            };
            var name = joinCnPlace(parts.province, parts.city, parts.district);
            if (!name) throw new Error('GeoCN 无行政区');
            var ip = String(data.ip || '');
            /* 同名沿用上次坐标（含 GPS）。GeoCN 偶尔只少报区县：新名称与上次同省市、
               且只是更粗一级时也沿用上次更细的位置，避免无谓重查坐标甚至定位失败。 */
            var canReuseLast = lastPlace && validCoords(lastPlace.latitude, lastPlace.longitude)
                && sameAutoPlace(lastPlace, { name: name });
            if (!canReuseLast && lastPlace && validCoords(lastPlace.latitude, lastPlace.longitude)) {
                var lastParts = String(lastPlace.name || '').split(' · ');
                var nextParts = String(name).split(' · ');
                if (nextParts.length >= 2 && nextParts.length < lastParts.length) {
                    canReuseLast = nextParts.every(function (part, index) { return lastParts[index] === part; });
                }
            }
            if (canReuseLast) return { place: lastPlace, ip: ip, provider: 'geocn' };
            return geocodeGeoParts(parts).then(function (coords) {
                return {
                    place: resultFromCoords(name, coords.latitude, coords.longitude),
                    ip: ip,
                    provider: 'geocn',
                };
            });
        });
    }

    /* 只信 GeoCN；失败直接抛错，由上层决定保留上次位置或请求精确定位。
       绝不退到 ip.sb / ipinfo / DB-IP：同一出口它们会给出不同城市。 */
    function detectIpPlace(lastPlace) {
        return fetchGeoCNPlace(lastPlace);
    }

    function reversePlaceInfo(lat, lon) {
        var url = REVERSE_GEO_URL + '&latitude=' + encodeURIComponent(lat) + '&longitude=' + encodeURIComponent(lon);
        return fetchJson(url, 5000).then(function (data) {
            if (!data) return null;
            if (data.countryCode === 'CN') {
                var name = joinCnPlace(data.principalSubdivision, data.city, data.locality);
                if (!name) return null;
                return {
                    name: String(name).slice(0, 30),
                    province: String(data.principalSubdivision || ''),
                    city: String(data.city || data.locality || ''),
                    district: String(data.locality || ''),
                };
            }
            var label = [data.city || data.locality, data.countryName].filter(Boolean).join(' · ');
            if (!label) return null;
            return {
                name: label.slice(0, 30),
                province: '',
                city: String(data.city || data.locality || ''),
                district: '',
            };
        }).catch(function () { return null; });
    }

    function reversePlaceName(lat, lon) {
        return reversePlaceInfo(lat, lon).then(function (info) {
            return info && info.name ? info.name : '我的位置';
        });
    }

    function geoDisplayName(item) {
        if (item.country_code === 'CN') return joinCnPlace(item.admin1, item.name) || item.name || '';
        return [item.name, item.country].filter(Boolean).join(' · ');
    }

    function geoScore(item, query) {
        var name = String(item.name || '');
        var exact = (name === query || name === query + '市') ? 30 : 0;
        var feature = { PPLC: 18, PPLA: 16, PPLA2: 14, PPLA3: 11, PPLA4: 8, PPL: 4 }[item.feature_code] || 0;
        var population = Math.min(16, Math.log10(Math.max(1, Number(item.population) || 1)) * 2.1);
        var cn = item.country_code === 'CN' ? 5 : 0;
        return exact + feature + population + cn;
    }

    /* 中文城市名直接查 Open-Meteo 常排不准（「大连」会先给外省小村），
       同时查「补市字 / 原名」两份，再按行政等级、人口与精确匹配重排。 */
    function searchPlaces(query) {
        var cleaned = String(query || '').trim().slice(0, 30);
        if (!cleaned) {
            setLocMessage('先输入城市或区县名');
            return;
        }
        var variants;
        if (/[市县区旗州盟]$/.test(cleaned)) {
            variants = [cleaned];
            if (cleaned.length > 1 && /市$/.test(cleaned)) variants.push(cleaned.slice(0, -1));
        } else {
            variants = [cleaned + '市', cleaned];
        }
        var seq = ++locSearchSeq;
        setLocMessage('正在搜索…');
        if (locResultsEl) locResultsEl.innerHTML = '';

        Promise.all(variants.map(function (term) {
            var url = GEOCODE_URL + '?name=' + encodeURIComponent(term) + '&count=8&language=zh&format=json';
            return fetchJson(url, 5000).then(function (json) {
                return { ok: true, list: json && Array.isArray(json.results) ? json.results : [] };
            }, function () {
                return { ok: false, list: [] };
            });
        })).then(function (groups) {
            if (seq !== locSearchSeq) return;
            var anyOk = groups.some(function (group) { return group.ok; });
            if (!anyOk) {
                setLocMessage('搜索失败，请检查网络后重试');
                return;
            }
            var seen = {};
            var merged = [];
            groups.forEach(function (group) {
                group.list.forEach(function (item) {
                    if (!item) return;
                    var lat = Number(item.latitude);
                    var lon = Number(item.longitude);
                    if (!validCoords(lat, lon)) return;
                    var id = item.id !== undefined && item.id !== null
                        ? String(item.id)
                        : lat.toFixed(3) + ',' + lon.toFixed(3);
                    if (seen[id]) return;
                    seen[id] = true;
                    merged.push(item);
                });
            });
            if (!merged.length) {
                setLocMessage('没有找到「' + cleaned + '」，换个城市名试试');
                return;
            }
            /* 只留真正的城镇 / 行政区：排除「同名小村」把结果刷屏，保留人口较大的 PPL */
            var official = merged.filter(function (item) {
                var code = item.feature_code;
                var big = Number(item.population) >= 20000;
                return big || code === 'PPLC' || code === 'PPLA' || code === 'PPLA2'
                    || code === 'PPLA3' || code === 'PPLA4';
            });
            if (!official.length) {
                setLocMessage('没有找到可用的城市，试试换个全称或使用精确定位');
                return;
            }
            merged = official;
            merged.sort(function (a, b) { return geoScore(b, cleaned) - geoScore(a, cleaned); });
            var picks = merged.slice(0, 5);
            if (locResultsEl) {
                locResultsEl.innerHTML = picks.map(function (item) {
                    var name = geoDisplayName(item) || String(item.name || '');
                    var subParts = [];
                    if (item.admin2) subParts.push(item.admin2);
                    if (item.country) subParts.push(item.country);
                    var lat = Number(item.latitude);
                    var lon = Number(item.longitude);
                    var key = 'm:' + (item.id !== undefined && item.id !== null ? item.id : lat.toFixed(3) + ',' + lon.toFixed(3));
                    return '<button class="dr-loc-result" type="button" data-dr-loc-result'
                        + ' data-name="' + esc(name) + '" data-lat="' + lat + '" data-lon="' + lon + '" data-key="' + esc(key) + '">'
                        + '<strong>' + esc(name) + '</strong>'
                        + '<span>' + esc(subParts.join(' · ')) + '</span>'
                        + '</button>';
                }).join('');
            }
            setLocMessage('');
        });
    }

    /* ==================== 天气：数据与图标 ==================== */
    function weatherMeta(code, isDay) {
        var known = WEATHER_CODES[Number(code)] || ['多云', 'partly'];
        return { label: known[0], kind: known[1], isDay: !!isDay };
    }

    function weatherSvg(inner) {
        return '<svg viewBox="0 0 24 24" fill="none" stroke-linecap="round" stroke-linejoin="round"'
            + ' aria-hidden="true" focusable="false">' + inner + '</svg>';
    }

    function weatherIcon(kind, isDay) {
        var cloud = '<path class="dr-wi-ink" stroke-width="1.6" d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>';
        var sunRays = '<path class="dr-wi-sun" stroke-width="1.5" d="M12 2.6v2.1M12 19.3v2.1M4.7 4.7l1.5 1.5M17.8 17.8l1.5 1.5M2.6 12h2.1M19.3 12h2.1M4.7 19.3l1.5-1.5M17.8 6.2l1.5-1.5"/>';

        if (kind === 'clear') {
            if (isDay) {
                return weatherSvg(
                    '<circle class="dr-wi-sun" cx="12" cy="12" r="3.6" stroke-width="1.6"/>' + sunRays
                );
            }
            return weatherSvg(
                '<path class="dr-wi-sun" stroke-width="1.6" d="M20.2 14.4A8.6 8.6 0 0 1 9.6 3.8a8.6 8.6 0 1 0 10.6 10.6Z"/>'
                + '<path class="dr-wi-sun" stroke-width="1.4" d="M16.8 4.2v2.4M15.6 5.4h2.4M20 8.2v1.6M19.2 9h1.6"/>'
            );
        }
        if (kind === 'partly') {
            if (isDay) {
                return weatherSvg(
                    '<circle class="dr-wi-sun" cx="8.2" cy="7.6" r="2.7" stroke-width="1.5"/>'
                    + '<path class="dr-wi-sun" stroke-width="1.5" d="M8.2 2.3v1.5M3.5 3.7l1 1M2.4 8h1.5M13 3.7l-1 1"/>'
                    + '<g transform="translate(2.6 4.2) scale(0.86)">' + cloud + '</g>'
                );
            }
            return weatherSvg(
                '<path class="dr-wi-sun" stroke-width="1.5" d="M8.8 3.2a4.2 4.2 0 0 0 4.3 5.6 4.2 4.2 0 1 1-4.3-5.6Z"/>'
                + '<g transform="translate(2.6 4.2) scale(0.86)">' + cloud + '</g>'
            );
        }
        if (kind === 'cloudy') {
            return weatherSvg('<g transform="translate(0 1.2)">' + cloud + '</g>');
        }
        if (kind === 'fog') {
            return weatherSvg('<path class="dr-wi-ink" stroke-width="1.6" d="M4 8.5h16M6.5 12.5h11M4 16.5h16M8 20.5h8"/>');
        }
        if (kind === 'rain') {
            return weatherSvg(
                '<g transform="translate(0 -2.4)">' + cloud + '</g>'
                + '<path class="dr-wi-ink" stroke-width="1.6" d="M8.5 18.2l-1 2.8M12.5 18.2l-1 2.8M16.5 18.2l-1 2.8"/>'
            );
        }
        if (kind === 'snow') {
            return weatherSvg(
                '<g transform="translate(0 -2.4)">' + cloud + '</g>'
                + '<path class="dr-wi-sun" stroke-width="1.5" d="M8 17.3v3.8M6.1 19.2h3.8M12 18.1v3.8M10.1 20h3.8M16 17.3v3.8M14.1 19.2h3.8"/>'
            );
        }
        if (kind === 'thunder') {
            return weatherSvg(
                '<g transform="translate(0 -2.4)">' + cloud + '</g>'
                + '<path class="dr-wi-fill-sun" d="M12.9 14.5 9.5 19h2.7l-.8 3.8 4.3-5h-2.8l1.5-3.3Z"/>'
            );
        }
        return weatherSvg('<g transform="translate(0 1.2)">' + cloud + '</g>');
    }

    function roundTemp(value) {
        var num = Math.round(Number(value));
        if (!isFinite(num)) return '--';
        return (num < 0 ? '−' : '') + Math.abs(num);
    }

    function tempText(value) {
        return roundTemp(value) + '°';
    }

    function spokenTemp(value) {
        var num = Math.round(Number(value));
        if (!isFinite(num)) return '';
        return (num < 0 ? '零下' + Math.abs(num) : String(num)) + '摄氏度';
    }

    function windDirName(deg) {
        if (!isFiniteNumber(deg)) return '';
        var names = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'];
        var index = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
        return names[index];
    }

    function windLevel(kmh) {
        if (!isFiniteNumber(kmh)) return 0;
        var bounds = [1, 6, 12, 20, 29, 39, 50, 62, 75, 89, 103, 118];
        var level = 0;
        for (var i = 0; i < bounds.length; i++) {
            if (kmh >= bounds[i]) level = i + 1;
        }
        return Math.min(level, 12);
    }

    function windText(kmh, deg) {
        var level = windLevel(kmh);
        if (level === 0) return '静风';
        var dir = windDirName(deg);
        return dir ? dir + '风 ' + level + ' 级' : '风力 ' + level + ' 级';
    }

    function normalizeWeather(payload) {
        var cur = payload && payload.current;
        var daily = payload && payload.daily;
        if (!cur || !daily || !Array.isArray(daily.temperature_2m_max) || !Array.isArray(daily.temperature_2m_min)) {
            return null;
        }
        var data = {
            temp: Number(cur.temperature_2m),
            feels: Number(cur.apparent_temperature),
            humidity: Number(cur.relative_humidity_2m),
            wind: Number(cur.wind_speed_10m),
            windDir: Number(cur.wind_direction_10m),
            isDay: Number(cur.is_day) === 1,
            code: Number(cur.weather_code),
            high: Number(daily.temperature_2m_max[0]),
            low: Number(daily.temperature_2m_min[0]),
            time: typeof cur.time === 'string' ? cur.time : '',
        };
        if (!isFiniteNumber(data.temp) || !isFiniteNumber(data.feels) || !isFiniteNumber(data.humidity)
            || !isFiniteNumber(data.wind) || !isFiniteNumber(data.windDir) || !isFiniteNumber(data.code)
            || !isFiniteNumber(data.high) || !isFiniteNumber(data.low)) {
            return null;
        }
        return data;
    }

    function validStoredWeather(data) {
        return !!(data && isFiniteNumber(data.temp) && isFiniteNumber(data.feels)
            && isFiniteNumber(data.humidity) && isFiniteNumber(data.wind)
            && isFiniteNumber(data.windDir) && isFiniteNumber(data.code)
            && isFiniteNumber(data.high) && isFiniteNumber(data.low)
            && typeof data.isDay === 'boolean' && typeof data.time === 'string');
    }

    function readWeatherCache(place) {
        if (!place) return null;
        try {
            var raw = JSON.parse(localStorage.getItem(WEATHER_CACHE_KEY) || 'null');
            if (!raw || raw.place !== place.key || !isFiniteNumber(raw.ts) || !validStoredWeather(raw.data)) {
                return null;
            }
            /* 过期快照不当作当前天气展示（否则断网 / 拦截时旧数据会一直挂着） */
            if (Date.now() - raw.ts > WEATHER_SNAPSHOT_TTL) return null;
            return raw;
        } catch (error) {
            return null;
        }
    }

    function writeWeatherCache(place, data, ts) {
        if (!place) return;
        try {
            localStorage.setItem(WEATHER_CACHE_KEY, JSON.stringify({
                place: place.key,
                ts: ts,
                data: data,
            }));
            /* 旧版快照（可能来自错误城市 / 旧坐标）丢掉 */
            try { localStorage.removeItem('annie-weather-v2'); } catch (ignore) {}
        } catch (error) { /* 隐私模式 / 配额满：不缓存也能用 */ }
    }

    /* 用实际抓取时间（不是接口 15 分钟粒度的观测时间），点刷新后能立刻看到时间变化 */
    function weatherTimeText(data, ts) {
        var date = new Date(ts || Date.now());
        return pad2(date.getHours()) + ':' + pad2(date.getMinutes());
    }

    function weatherUrl(place) {
        var params = new URLSearchParams({
            latitude: String(place.latitude),
            longitude: String(place.longitude),
            current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,weather_code,wind_speed_10m,wind_direction_10m',
            daily: 'temperature_2m_max,temperature_2m_min',
            timezone: 'Asia/Shanghai',
            forecast_days: '1',
            /* 每次带时间戳，避开浏览器 / 中间代理对同一 GET 地址的复用 */
            _: String(Date.now()),
        });
        return WEATHER_ENDPOINT + '?' + params.toString();
    }

    /* ==================== 天气：渲染 ==================== */
    function weatherCardHtml(index, mobile) {
        return ''
            + '<section class="dr-card dr-weather' + (mobile ? ' mobile-weather' : '') + '" style="--dr-i:' + index + '" aria-label="天气" aria-busy="true">'
            +   '<div class="dr-card-head">'
            +       '<button class="dr-locate" type="button" data-dr-locate aria-expanded="false" aria-controls="drLocPanel" title="更换天气位置">'
            +           '<i class="ri-map-pin-line" aria-hidden="true"></i>'
            +           '<span class="dr-place-text" data-dr-place>正在定位…</span>'
            +           '<i class="ri-arrow-down-s-line dr-locate-caret" aria-hidden="true"></i>'
            +       '</button>'
            +       '<div class="dr-card-tools">'
            +           '<button class="dr-refresh" type="button" aria-label="刷新天气" title="刷新天气">'
            +               '<i class="ri-refresh-line" aria-hidden="true"></i>'
            +           '</button>'
            +           (mobile ? '<button class="dr-weather-toggle" type="button" data-dr-weather-toggle aria-expanded="false" aria-controls="drWeatherBody" aria-label="展开天气详情" title="展开天气详情"><i class="ri-arrow-down-s-line" aria-hidden="true"></i></button>' : '')
            +       '</div>'
            +   '</div>'
            +   '<div class="dr-loc-panel" id="drLocPanel" data-dr-loc-panel hidden>'
            +       '<div class="dr-loc-head">'
            +           '<span>天气位置</span>'
            +           '<button class="dr-loc-close" type="button" data-dr-loc-close aria-label="关闭位置设置">'
            +               '<i class="ri-close-line" aria-hidden="true"></i>'
            +           '</button>'
            +       '</div>'
            +       '<p class="dr-loc-current" data-dr-loc-current>当前：正在定位…</p>'
            +       '<div class="dr-loc-actions">'
            +           '<button class="dr-loc-action" type="button" data-dr-loc-auto>'
            +               '<i class="ri-global-line" aria-hidden="true"></i>'
            +               '<span><strong>网络自动定位</strong><small>优先 GeoCN 离线库，精确到区县</small></span>'
            +           '</button>'
            +           '<button class="dr-loc-action" type="button" data-dr-loc-gps>'
            +               '<i class="ri-send-plane-line" aria-hidden="true"></i>'
            +               '<span><strong>浏览器精确定位</strong><small>使用精确位置</small></span>'
            +           '</button>'
            +       '</div>'
            +       '<form class="dr-loc-form" data-dr-loc-form novalidate>'
            +           '<input class="dr-loc-input" type="search" name="q" data-dr-loc-input placeholder="搜索城市名"'
            +               ' aria-label="搜索城市或区县" maxlength="30" autocomplete="off" enterkeyhint="search">'
            +           '<button class="dr-loc-submit" type="submit">搜索</button>'
            +       '</form>'
            +       '<p class="dr-loc-msg" data-dr-loc-msg role="status" aria-live="polite"></p>'
            +       '<div class="dr-loc-results" data-dr-loc-results></div>'
            +   '</div>'
            +   '<div class="dr-weather-body"' + (mobile ? ' id="drWeatherBody"' : '') + ' data-dr-weather-body></div>'
            +   '<span class="dr-sr-only" role="status" aria-live="polite" data-dr-weather-status></span>'
            + '</section>';
    }

    function loadingWeatherHtml() {
        var fact = ''
            + '<div aria-hidden="true">'
            +   '<span class="dr-skeleton dr-sk-label"></span>'
            +   '<span class="dr-skeleton dr-sk-value"></span>'
            + '</div>';
        return ''
            + '<div class="dr-weather-main" aria-hidden="true">'
            +   '<span class="dr-skeleton dr-sk-icon"></span>'
            +   '<div class="dr-weather-reading">'
            +       '<span class="dr-skeleton dr-sk-temp"></span>'
            +       '<span class="dr-skeleton dr-sk-cond"></span>'
            +   '</div>'
            + '</div>'
            + '<div class="dr-weather-facts-wrap"><div class="dr-weather-facts" aria-hidden="true">' + fact + fact + fact + fact + '</div></div>'
            + '<div class="dr-weather-foot-wrap"><div class="dr-weather-foot" aria-hidden="true">'
            +   '<span class="dr-skeleton dr-sk-foot"></span>'
            +   '<span class="dr-skeleton dr-sk-src"></span>'
            + '</div></div>';
    }

    function successWeatherHtml(data, ts) {
        var meta = weatherMeta(data.code, data.isDay);
        var time = weatherTimeText(data, ts);
        return ''
            + '<div class="dr-weather-main">'
            +   '<span class="dr-weather-icon" aria-hidden="true">' + weatherIcon(meta.kind, data.isDay) + '</span>'
            +   '<div class="dr-weather-reading">'
            +       '<p class="dr-weather-temp" aria-label="' + esc(spokenTemp(data.temp)) + '">'
            +           '<span aria-hidden="true">' + roundTemp(data.temp) + '</span>'
            +           '<span class="dr-weather-temp-unit" aria-hidden="true">°C</span>'
            +       '</p>'
            +       '<p class="dr-weather-cond">' + esc(meta.label) + '</p>'
            +   '</div>'
            + '</div>'
            + '<div class="dr-weather-facts-wrap">'
            +   '<div class="dr-weather-facts">'
            +     '<div><span>体感</span><strong>' + tempText(data.feels) + '</strong></div>'
            +     '<div><span>湿度</span><strong>' + Math.round(data.humidity) + '%</strong></div>'
            +     '<div><span>风力</span><strong>' + esc(windText(data.wind, data.windDir)) + '</strong></div>'
            +     '<div><span>今日</span><strong>' + tempText(data.low) + ' ~ ' + tempText(data.high) + '</strong></div>'
            +   '</div>'
            + '</div>'
            + '<div class="dr-weather-foot-wrap">'
            +   '<div class="dr-weather-foot">'
            +     '<span class="dr-weather-updated">' + esc(time) + ' 更新</span>'
            +     '<span class="dr-weather-src">Open-Meteo</span>'
            +   '</div>'
            + '</div>';
    }

    function errorWeatherHtml() {
        return ''
            + '<div class="dr-weather-error">'
            +   '<span class="dr-weather-icon" aria-hidden="true">' + weatherIcon('cloudy', true) + '</span>'
            +   '<p>天气暂时没取到</p>'
            +   '<button class="dr-weather-retry" type="button" data-dr-weather-retry>再试一次</button>'
            + '</div>';
    }

    function setWeatherStatus(text) {
        if (!weatherStatusEl) return;
        if (weatherStatusEl.textContent !== text) weatherStatusEl.textContent = text;
    }

    function renderWeather(data, ts) {
        if (!weatherBody) return;
        weatherBody.innerHTML = successWeatherHtml(data, ts || weatherFetchedAt || Date.now());
        if (weatherCard) weatherCard.classList.remove('is-stale');
    }

    function scheduleWeatherRefresh(delay) {
        window.clearTimeout(weatherRefreshTimer);
        if (!weatherFetchedAt) return;
        var wait = typeof delay === 'number'
            ? delay
            : Math.max(60000, weatherFetchedAt + WEATHER_REFRESH - Date.now() + 1000);
        weatherRefreshTimer = window.setTimeout(function () {
            if (!document.hidden) loadWeather(false);
        }, wait);
    }

    async function loadWeather(force) {
        if (!weatherCard || !currentPlace) return;
        /* 手动刷新 / 重试：即使前一个请求还在路上，也取消它立刻重发，不被并发守卫吞掉 */
        if (weatherLoading) {
            if (!force) return;
            cancelWeatherRequest();
        }
        var place = currentPlace;
        var now = Date.now();
        if (!force && weatherData && now - weatherFetchedAt < WEATHER_REFRESH) {
            scheduleWeatherRefresh();
            return;
        }

        weatherLoading = true;
        var seq = ++weatherRequestSeq;
        weatherCard.classList.add('is-loading');
        weatherCard.setAttribute('aria-busy', 'true');
        if (weatherRefreshBtn) weatherRefreshBtn.setAttribute('aria-label', '正在刷新天气');
        if (!weatherData) {
            weatherBody.innerHTML = loadingWeatherHtml();
            setWeatherStatus('正在获取天气…');
        } else {
            /* 已有上次结果：先原样留着，只把底部说明换成「正在更新…」，不闪骨架 */
            var updatedEl = weatherBody.querySelector('.dr-weather-updated');
            if (updatedEl) updatedEl.textContent = '正在刷新…';
            setWeatherStatus('正在更新天气…');
        }

        var controller = typeof AbortController === 'function' ? new AbortController() : null;
        if (controller) weatherAbort = controller;
        var timeoutId = window.setTimeout(function () {
            if (controller) controller.abort();
        }, WEATHER_TIMEOUT);

        try {
            var response = await fetch(weatherUrl(place), {
                method: 'GET',
                mode: 'cors',
                credentials: 'omit',
                cache: 'no-store',
                headers: { Accept: 'application/json' },
                signal: controller ? controller.signal : undefined,
            });
            if (!response.ok) throw new Error('天气接口返回 ' + response.status);
            var json = await response.json();
            var data = normalizeWeather(json);
            if (!data) throw new Error('天气数据不完整');
            if (seq !== weatherRequestSeq) return;
            var fetchedAt = Date.now();
            weatherData = data;
            weatherFetchedAt = fetchedAt;
            writeWeatherCache(place, data, fetchedAt);
            renderWeather(data, fetchedAt);
            setWeatherStatus('天气已更新：' + weatherMeta(data.code, data.isDay).label + '，' + spokenTemp(data.temp));
        } catch (error) {
            if (seq !== weatherRequestSeq) return;
            if (weatherData) {
                /* 已有旧数据就留着，只标记「未刷新」；页面不闪空白 */
                renderWeather(weatherData, weatherFetchedAt);
                if (weatherCard) weatherCard.classList.add('is-stale');
                setWeatherStatus('天气刷新失败，继续显示上次的数据');
                scheduleWeatherRefresh(WEATHER_RETRY);
            } else {
                weatherBody.innerHTML = errorWeatherHtml();
                setWeatherStatus('天气暂时没取到');
            }
        } finally {
            window.clearTimeout(timeoutId);
            if (weatherAbort === controller) weatherAbort = null;
            if (seq === weatherRequestSeq) {
                weatherLoading = false;
                if (weatherCard) {
                    weatherCard.classList.remove('is-loading');
                    weatherCard.setAttribute('aria-busy', 'false');
                }
                if (weatherRefreshBtn) weatherRefreshBtn.setAttribute('aria-label', '刷新天气');
                if (weatherCard && weatherData && currentPlace === place
                    && !weatherCard.classList.contains('is-stale')) {
                    scheduleWeatherRefresh();
                }
            }
        }
    }

    function cancelWeatherRequest() {
        weatherRequestSeq += 1;
        if (weatherAbort) {
            try { weatherAbort.abort(); } catch (error) {}
            weatherAbort = null;
        }
        weatherLoading = false;
        window.clearTimeout(weatherRefreshTimer);
        weatherRefreshTimer = 0;
        if (weatherCard) {
            weatherCard.classList.remove('is-loading', 'is-stale');
        }
        if (weatherRefreshBtn) weatherRefreshBtn.setAttribute('aria-label', '刷新天气');
    }

    /* ==================== 位置面板与切换 ==================== */
    function setLocMessage(text) {
        if (!locMsgEl) return;
        if (locMsgEl.textContent !== text) locMsgEl.textContent = text;
    }

    function updateLocPanelCurrent() {
        if (!locCurrentEl) return;
        if (!currentPlace) {
            locCurrentEl.textContent = locFailed ? '当前：定位失败，可搜索城市或重试' : (placeTextEl && placeTextEl.textContent === '请求精确定位…' ? '当前：正在请求浏览器精确定位…' : '当前：正在定位…');
            return;
        }
        var source = sourceLabel(currentPlace.source);
        locCurrentEl.textContent = '当前：' + currentPlace.name + (source ? '（' + source + '）' : '');
    }

    function updatePlaceLabel() {
        if (!currentPlace) return;
        if (placeTextEl) placeTextEl.textContent = currentPlace.name;
        if (locateBtn) {
            locateBtn.title = '更换天气位置（当前：' + currentPlace.name + '）';
            locateBtn.setAttribute('aria-label', '天气位置：' + currentPlace.name + '，点击更换');
        }
        updateLocPanelCurrent();
    }

    function closeLocPanel(focusBack) {
        if (!locPanelOpen) return;
        locPanelOpen = false;
        if (locPanel) locPanel.hidden = true;
        if (locateBtn) {
            locateBtn.setAttribute('aria-expanded', 'false');
            if (focusBack) {
                try { locateBtn.focus({ preventScroll: true }); } catch (error) { locateBtn.focus(); }
            }
        }
    }

    function openLocPanel() {
        if (!locPanel || locPanelOpen) return;
        locPanelOpen = true;
        locPanel.hidden = false;
        if (locateBtn) locateBtn.setAttribute('aria-expanded', 'true');
        updateLocPanelCurrent();
        setLocMessage('');
        if (locSearchInput && !weatherCard.classList.contains('mobile-weather')) {
            try { locSearchInput.focus({ preventScroll: true }); } catch (error) { locSearchInput.focus(); }
        }
    }

    function applyPlace(place, options) {
        if (!mounted || !place) return;
        var opts = options || {};
        cancelWeatherRequest();
        locFailed = false;
        currentPlace = place;
        updatePlaceLabel();
        var cached = readWeatherCache(place);
        if (cached) {
            weatherData = cached.data;
            weatherFetchedAt = cached.ts;
            renderWeather(weatherData, weatherFetchedAt);
        } else {
            weatherData = null;
            weatherFetchedAt = 0;
            if (weatherBody) weatherBody.innerHTML = loadingWeatherHtml();
        }
        loadWeather(true);
        if (!opts.keepPanel) closeLocPanel(true);
    }

    /* 全部来源失败且没有上次位置：不再默认沈阳，直接提示重试 / 选择城市 */
    function showLocationError() {
        currentPlace = null;
        locFailed = true;
        cancelWeatherRequest();
        weatherData = null;
        weatherFetchedAt = 0;
        if (weatherCard) {
            weatherCard.classList.remove('is-loading');
            weatherCard.setAttribute('aria-busy', 'false');
        }
        if (placeTextEl) placeTextEl.textContent = '点此选择位置';
        if (locateBtn) {
            locateBtn.title = '定位失败，点击选择天气位置';
            locateBtn.setAttribute('aria-label', '定位失败，点击选择天气位置');
        }
        if (weatherBody) weatherBody.innerHTML = errorWeatherHtml();
        updateLocPanelCurrent();
        setWeatherStatus('定位失败，请重试或手动选择城市');
    }

    function detectInitialAuto() {
        var lastAuto = readAutoCache();
        var hasLast = !!(lastAuto && lastAuto.place);
        var seq = ++autoSeq;

        if (hasLast) {
            /* 每次打开都先显示上次位置 + 上次天气，再后台重新请求定位；不出现空白 / 正在定位 */
            writePlacePrefs({ mode: 'auto', saved: null, lastAuto: lastAuto.place });
            applyPlace(lastAuto.place);
        } else {
            currentPlace = null;
            locFailed = false;
            cancelWeatherRequest();
            weatherData = null;
            weatherFetchedAt = 0;
            if (weatherBody) weatherBody.innerHTML = loadingWeatherHtml();
            if (weatherCard) {
                weatherCard.classList.add('is-loading');
                weatherCard.setAttribute('aria-busy', 'true');
            }
            if (placeTextEl) placeTextEl.textContent = '正在定位…';
            if (locateBtn) {
                locateBtn.title = '更换天气位置';
                locateBtn.setAttribute('aria-label', '正在定位，点击更换天气位置');
            }
            updateLocPanelCurrent();
            setWeatherStatus('正在获取位置…');
        }

        if (navigator.onLine === false || typeof fetch !== 'function') {
            if (!hasLast) requestPreciseFallback(seq);
            return;
        }

        detectIpPlace(hasLast ? lastAuto.place : null).then(function (result) {
            if (!mounted || seq !== autoSeq) return;
            var place = result.place;
            /* 同名（精确到区县）沿用上次对象，保留 GPS 精确坐标与已有天气缓存 */
            if (hasLast && sameAutoPlace(lastAuto.place, place)) place = lastAuto.place;
            writeAutoCache(place, result.ip);
            writePlacePrefs({ mode: 'auto', saved: null, lastAuto: place });
            /* 位置没变：之前的天气刷新已经用这个地点在跑，别再取消重来 */
            if (currentPlace && currentPlace.key === place.key) return;
            applyPlace(place);
        }).catch(function () {
            if (!mounted || seq !== autoSeq) return;
            /* 有上次位置就安静保留，不闪空白也不改成默认城市 */
            if (hasLast) return;
            requestPreciseFallback(seq);
        });
    }

    function geolocationErrorText(error) {
        if (error && error.code === 1) return '没有获得定位权限，请在浏览器地址栏允许后重试';
        if (error && error.code === 3) return '定位超时，请稍后重试';
        return '暂时获取不到当前位置，请重试';
    }

    /* 全部 IP 来源失败且没有上次位置：不再默认沈阳，改为请求浏览器精确定位。
       成功后写入自动缓存（模式仍是 auto：下次打开照常先显示它再重新探测 IP）。 */
    function requestPreciseFallback(seq) {
        if (!navigator.geolocation || window.isSecureContext === false) {
            showLocationError();
            return;
        }
        locFailed = false;
        currentPlace = null;
        cancelWeatherRequest();
        weatherData = null;
        weatherFetchedAt = 0;
        if (weatherBody) weatherBody.innerHTML = loadingWeatherHtml();
        if (weatherCard) {
            weatherCard.classList.add('is-loading');
            weatherCard.setAttribute('aria-busy', 'true');
        }
        if (placeTextEl) placeTextEl.textContent = '请求精确定位…';
        if (locateBtn) {
            locateBtn.title = '正在请求精确定位';
            locateBtn.setAttribute('aria-label', '正在请求精确定位，点击选择天气位置');
        }
        updateLocPanelCurrent();
        setWeatherStatus('正在请求浏览器精确定位…');
        navigator.geolocation.getCurrentPosition(function (position) {
            if (!mounted || seq !== autoSeq) return;
            var lat = Number(position.coords.latitude);
            var lon = Number(position.coords.longitude);
            if (!validCoords(lat, lon)) {
                showLocationError();
                return;
            }
            setWeatherStatus('正在识别位置…');
            reversePlaceInfo(lat, lon).then(function (info) {
                if (!mounted || seq !== autoSeq) return;
                if (!info || !info.name) {
                    showLocationError();
                    return;
                }
                var place = {
                    name: info.name,
                    latitude: lat,
                    longitude: lon,
                    key: 'gps:' + lat.toFixed(3) + ',' + lon.toFixed(3),
                    source: 'gps',
                };
                writeAutoCache(place, '');
                writePlacePrefs({ mode: 'auto', saved: null, lastAuto: place });
                applyPlace(place);
            });
        }, function (error) {
            if (!mounted || seq !== autoSeq) return;
            showLocationError();
            setLocMessage(geolocationErrorText(error));
        }, { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 });
    }

    function useGpsLocation() {
        if (!navigator.geolocation) {
            setLocMessage('这个浏览器不支持精确定位');
            return;
        }
        if (window.isSecureContext === false) {
            setLocMessage('精确定位需要 HTTPS 或 localhost 打开本站');
            return;
        }
        setLocMessage('正在请求浏览器定位…');
        navigator.geolocation.getCurrentPosition(function (position) {
            var lat = Number(position.coords.latitude);
            var lon = Number(position.coords.longitude);
            if (!validCoords(lat, lon)) {
                setLocMessage('定位结果无效，请重试');
                return;
            }
            setLocMessage('已获取坐标，正在识别城市…');
            reversePlaceName(lat, lon).then(function (name) {
                if (!mounted) return;
                var place = {
                    name: name,
                    latitude: lat,
                    longitude: lon,
                    key: 'gps:' + lat.toFixed(3) + ',' + lon.toFixed(3),
                    source: 'gps',
                };
                writePlacePrefs({ mode: 'gps', saved: place, lastAuto: prefs.lastAuto });
                applyPlace(place);
            });
        }, function (error) {
            setLocMessage(geolocationErrorText(error));
        }, { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 });
    }

    function useAutoLocation() {
        if (navigator.onLine === false) {
            setLocMessage('当前网络离线，没法自动定位');
            return;
        }
        var seq = ++autoSeq;
        setLocMessage('正在按网络重新定位…');
        var autoLast = readAutoCache();
        detectIpPlace(autoLast ? autoLast.place : null).then(function (result) {
            if (!mounted || seq !== autoSeq) return;
            writeAutoCache(result.place, result.ip);
            writePlacePrefs({ mode: 'auto', saved: null, lastAuto: result.place });
            applyPlace(result.place);
        }).catch(function () {
            if (!mounted || seq !== autoSeq) return;
            setLocMessage('自动定位失败，可以重试、搜索城市或使用精确定位');
        });
    }

    function initWeather() {
        if (!weatherCard || !weatherBody) return;

        placeTextEl = weatherCard.querySelector('[data-dr-place]');
        locateBtn = weatherCard.querySelector('[data-dr-locate]');
        locPanel = weatherCard.querySelector('[data-dr-loc-panel]');
        locCurrentEl = weatherCard.querySelector('[data-dr-loc-current]');
        locMsgEl = weatherCard.querySelector('[data-dr-loc-msg]');
        locResultsEl = weatherCard.querySelector('[data-dr-loc-results]');
        locSearchInput = weatherCard.querySelector('[data-dr-loc-input]');

        if (weatherRefreshBtn) {
            weatherRefreshBtn.addEventListener('click', function () {
                if (!currentPlace) {
                    if (locFailed) detectInitialAuto();
                    return;
                }
                loadWeather(true);
            });
        }
        weatherBody.addEventListener('click', function (event) {
            var target = event.target;
            if (target && target.closest && target.closest('[data-dr-weather-retry]')) {
                if (currentPlace) loadWeather(true);
                else detectInitialAuto();
            }
        });

        if (locateBtn) {
            locateBtn.addEventListener('click', function () {
                if (locPanelOpen) closeLocPanel(false);
                else openLocPanel();
            });
        }

        /* 手机摘要卡：默认只留一行，点箭头或卡片非交互区域展开详情；
           桌面侧栏没有 toggle，仍按原来的完整天气卡展示。 */
        var expandBtn = weatherCard.querySelector('[data-dr-weather-toggle]');
        if (expandBtn) {
            var toggleDetails = function () {
                var expanded = !weatherCard.classList.contains('is-expanded');
                weatherCard.classList.toggle('is-expanded', expanded);
                expandBtn.setAttribute('aria-expanded', String(expanded));
                expandBtn.setAttribute('aria-label', expanded ? '收起天气详情' : '展开天气详情');
                expandBtn.setAttribute('title', expanded ? '收起天气详情' : '展开天气详情');
            };
            expandBtn.addEventListener('click', toggleDetails);
            weatherCard.addEventListener('click', function (event) {
                var target = event.target;
                if (target && target.closest && target.closest('button, a, input, form, .dr-loc-panel')) return;
                toggleDetails();
            });
        }

        var closeBtn = weatherCard.querySelector('[data-dr-loc-close]');
        if (closeBtn) closeBtn.addEventListener('click', function () { closeLocPanel(true); });
        var gpsBtn = weatherCard.querySelector('[data-dr-loc-gps]');
        if (gpsBtn) gpsBtn.addEventListener('click', useGpsLocation);
        var autoBtn = weatherCard.querySelector('[data-dr-loc-auto]');
        if (autoBtn) autoBtn.addEventListener('click', useAutoLocation);

        var searchForm = weatherCard.querySelector('[data-dr-loc-form]');
        if (searchForm) {
            searchForm.addEventListener('submit', function (event) {
                event.preventDefault();
                var query = locSearchInput ? locSearchInput.value.trim() : '';
                if (!query) {
                    setLocMessage('先输入城市或区县名');
                    if (locSearchInput) locSearchInput.focus();
                    return;
                }
                searchPlaces(query);
            });
        }
        if (locResultsEl) {
            locResultsEl.addEventListener('click', function (event) {
                var button = event.target && event.target.closest ? event.target.closest('[data-dr-loc-result]') : null;
                if (!button) return;
                var lat = Number(button.getAttribute('data-lat'));
                var lon = Number(button.getAttribute('data-lon'));
                var name = button.getAttribute('data-name') || '';
                var key = button.getAttribute('data-key') || '';
                if (!name || !validCoords(lat, lon)) {
                    setLocMessage('这个地点不可用，请换一个');
                    return;
                }
                var place = {
                    name: name.slice(0, 30),
                    latitude: lat,
                    longitude: lon,
                    key: key || ('m:' + lat.toFixed(3) + ',' + lon.toFixed(3)),
                    source: 'manual',
                };
                writePlacePrefs({ mode: 'manual', saved: place, lastAuto: prefs.lastAuto });
                applyPlace(place);
            });
        }

        document.addEventListener('pointerdown', function (event) {
            if (!locPanelOpen || !weatherCard) return;
            if (!weatherCard.contains(event.target)) closeLocPanel(false);
        }, true);
        document.addEventListener('keydown', function (event) {
            if (event.key !== 'Escape' || !locPanelOpen) return;
            closeLocPanel(true);
        });

        prefs = readPlacePrefs();
        if ((prefs.mode === 'manual' || prefs.mode === 'gps') && prefs.saved) {
            applyPlace(prefs.saved, { keepPanel: true });
        } else {
            /* 旧版本的自动定位 lastAuto（v3 及以前）不再沿用，免得先闪一下旧城市 */
            if (!readAutoCache() && prefs.lastAuto) {
                prefs = { mode: 'auto', saved: null, lastAuto: null };
                writePlacePrefs(prefs);
            }
            detectInitialAuto();
        }

        window.addEventListener('online', function () {
            if (!mounted || weatherLoading) return;
            if (!currentPlace) {
                detectInitialAuto();
                return;
            }
            if (!weatherData || Date.now() - weatherFetchedAt >= WEATHER_REFRESH) loadWeather(true);
        });
    }

    /* ==================== 欢迎卡 / 今日一句 / 最近更新 / 小站一览 ==================== */
    function greetingForHour(hour) {
        if (hour < 5) return '夜深了，欢迎来坐坐';
        if (hour < 9) return '早上好，欢迎来坐坐';
        if (hour < 12) return '上午好，欢迎来坐坐';
        if (hour < 14) return '中午好，欢迎来坐坐';
        if (hour < 18) return '下午好，欢迎来坐坐';
        return '晚上好，欢迎来坐坐';
    }

    function welcomeCopy(now) {
        var date = now || new Date();
        return {
            date: pad2(date.getMonth() + 1) + '.' + pad2(date.getDate()) + ' ' + WEEKDAYS[date.getDay()],
            greeting: greetingForHour(date.getHours()),
        };
    }

    function welcomeCardHtml(index) {
        var copy = welcomeCopy();
        return ''
            + '<section class="dr-card dr-welcome" style="--dr-i:' + index + '" aria-labelledby="drWelcomeTitle">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-heart-line" aria-hidden="true"></i>WELCOME</span>'
            +       '<time class="dr-card-side" data-dr-date>' + esc(copy.date) + '</time>'
            +   '</div>'
            +   '<h2 class="dr-welcome-title" id="drWelcomeTitle" data-dr-greeting>' + esc(copy.greeting) + '</h2>'
            +   '<p class="dr-welcome-text">这里记录思考、阅读和日常灵感。不用赶路，挑一篇合眼缘的看看。</p>'
            +   '<p class="dr-welcome-sign"><span>Annie</span><span aria-hidden="true">·</span><span>RH 工作室</span></p>'
            + '</section>';
    }

    function syncClock() {
        var now = new Date();
        var copy = welcomeCopy(now);
        if (welcomeDateEl && welcomeDateEl.textContent !== copy.date) welcomeDateEl.textContent = copy.date;
        if (welcomeGreetingEl && welcomeGreetingEl.textContent !== copy.greeting) {
            welcomeGreetingEl.textContent = copy.greeting;
        }
        window.clearTimeout(clockTimer);
        var nextHour = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() + 1, 0, 2);
        clockTimer = window.setTimeout(syncClock, Math.max(30000, nextHour.getTime() - now.getTime()));
    }

    function mulberry32(seed) {
        var state = seed >>> 0;
        return function () {
            state = (state + 0x6d2b79f5) >>> 0;
            var t = state;
            t = Math.imul(t ^ (t >>> 15), t | 1);
            t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
            return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
        };
    }

    function seededQuoteOrder(cycle) {
        var total = QUOTES.length;
        var order = [];
        var i;
        for (i = 0; i < total; i++) order.push(i);
        var rand = mulberry32((cycle + 1) * 2654435761);
        for (i = total - 1; i > 0; i--) {
            var j = Math.floor(rand() * (i + 1));
            var swap = order[i];
            order[i] = order[j];
            order[j] = swap;
        }
        return order;
    }

    /* 每 36 天是一个周期：周期内每个索引恰好出现一次；换周期时重排，
       若新周期第一句恰好等于上周期最后一句，就把前两位对调。 */
    function quoteCycleOrder(cycle) {
        var order = seededQuoteOrder(cycle);
        if (cycle > 0 && order.length > 1) {
            var prev = seededQuoteOrder(cycle - 1);
            if (order[0] === prev[prev.length - 1]) {
                var first = order[0];
                order[0] = order[1];
                order[1] = first;
            }
        }
        return order;
    }

    function quoteDayInfo(now) {
        var date = now || new Date();
        var total = QUOTES.length;
        var dayNumber = Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
        var cycle = Math.floor(dayNumber / total);
        var pos = dayNumber - cycle * total;
        return { dayNumber: dayNumber, cycle: cycle, pos: pos, order: quoteCycleOrder(cycle) };
    }

    function readQuoteShift(dayNumber) {
        try {
            var raw = JSON.parse(localStorage.getItem(QUOTE_SHIFT_KEY) || 'null');
            if (raw && raw.day === dayNumber && isFiniteNumber(raw.shift)) {
                var total = QUOTES.length;
                return ((Math.floor(raw.shift) % total) + total) % total;
            }
        } catch (error) {}
        return 0;
    }

    function writeQuoteShift(dayNumber, shift) {
        try { localStorage.setItem(QUOTE_SHIFT_KEY, JSON.stringify({ day: dayNumber, shift: shift })); } catch (error) {}
    }

    function pickQuote(now) {
        var info = quoteDayInfo(now);
        var total = QUOTES.length;
        var shift = readQuoteShift(info.dayNumber);
        var slot = (info.pos + shift) % total;
        var index = info.order[slot];
        var raw = QUOTES[index] || QUOTES[0];
        return {
            text: raw.text,
            source: raw.source,
            note: raw.note || '',
            keys: Array.isArray(raw.keys) ? raw.keys : [],
            no: index + 1,
            index: index,
            dayNumber: info.dayNumber,
            shift: shift,
        };
    }

    function quoteKeysHtml(keys) {
        return (Array.isArray(keys) ? keys : []).map(function (key) {
            return '<span>#' + esc(key) + '</span>';
        }).join('');
    }

    function quoteCardHtml(index) {
        var quote = pickQuote();
        currentQuote = quote;
        return ''
            + '<section class="dr-card dr-quote" style="--dr-i:' + index + '" aria-label="今日一句">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-bookmark-3-line" aria-hidden="true"></i>今日一句</span>'
            +       '<span class="dr-card-side dr-quote-no" data-dr-quote-no>No.' + pad2(quote.no) + '</span>'
            +   '</div>'
            +   '<figure class="dr-quote-figure">'
            +       '<blockquote class="dr-quote-text"><p>“' + esc(quote.text) + '”</p></blockquote>'
            +       '<p class="dr-quote-note"><span class="dr-quote-note-tag">小注</span>' + esc(quote.note) + '</p>'
            +       '<figcaption class="dr-quote-source">'
            +           '<span class="dr-quote-keys" data-dr-quote-keys>' + quoteKeysHtml(quote.keys) + '</span>'
            +           '<span class="dr-quote-ref" data-dr-quote-ref>— ' + esc(quote.source) + '</span>'
            +       '</figcaption>'
            +   '</figure>'
            + '</section>';
    }

    function tweaksCardHtml(index) {
        var raw = Array.isArray(window.BLOG_TWEAKS) ? window.BLOG_TWEAKS : [];
        var items = raw.filter(function (item) {
            return !!(item && (item.text || item.label));
        }).slice(0, 2);
        cachedTweaks = items;
        if (!items.length) return '';
        return ''
            + '<section class="dr-card dr-tweaks" style="--dr-i:' + index + '" aria-label="最近折腾">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-tools-line" aria-hidden="true"></i>最近折腾</span>'
            +   '</div>'
            +   '<ul class="dr-tweak-list">'
            +       items.map(function (item) {
                return '<li>'
                    + '<div class="dr-tweak-meta">'
                    +   (item.emoji ? '<span class="dr-tweak-emoji" aria-hidden="true">' + esc(item.emoji) + '</span>' : '')
                    +   '<span class="dr-tweak-name">' + esc(item.label || '小更新') + '</span>'
                    +   '<time class="dr-tweak-date">' + esc(item.date || '') + '</time>'
                    + '</div>'
                    + '<p class="dr-tweak-text">' + esc(item.text || '') + '</p>'
                    + '</li>';
            }).join('')
            +   '</ul>'
            + '</section>';
    }

    function collectPosts() {
        /* 统计口径跟首页底部「查看全部 N 篇文章」一致（posts-data.js 里的全部条目）；
           「最近更新」再另行排除不公开和独立外链页，避免标题 / 链接对不上。 */
        var raw = Array.isArray(window.BLOG_POSTS) ? window.BLOG_POSTS : [];
        return raw.filter(function (post) {
            return !!(post && post.id !== undefined && post.id !== null && post.title);
        });
    }

    function latestPost(posts) {
        /* isPublic:false 不展示；externalPage 没有 /posts/<id>/ 静态页，拼出来会 404 */
        return posts.filter(function (post) {
            return post.isPublic !== false && !post.externalPage;
        }).sort(function (a, b) {
            var da = String(a.updated || a.date || '');
            var db = String(b.updated || b.date || '');
            if (da !== db) return db.localeCompare(da);
            return Number(b.id) - Number(a.id);
        })[0] || null;
    }

    function shortDate(value) {
        var matched = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value || ''));
        return matched ? matched[1] + '.' + matched[2] + '.' + matched[3] : '';
    }

    function latestCardHtml(post, index) {
        var href = baseUrl() + 'posts/' + encodeURIComponent(post.id) + '/';
        cachedLatest = post;
        cachedLatestHref = href;
        var tags = Array.isArray(post.tags) ? post.tags.filter(Boolean).slice(0, 2) : [];
        var tagsHtml = tags.length
            ? '<span class="dr-latest-tags">' + tags.map(function (tag, i) {
                return '<span' + (i === 0 ? ' class="is-cat"' : '') + '>' + (i === 0 ? '' : '#') + esc(tag) + '</span>';
            }).join('') + '</span>'
            : '<span></span>';
        var date = shortDate(post.updated || post.date);
        return ''
            + '<section class="dr-card dr-latest" style="--dr-i:' + index + '" aria-labelledby="drLatestTitle">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-article-line" aria-hidden="true"></i>最近更新</span>'
            +   '</div>'
            +   '<a class="dr-latest-link" href="' + esc(href) + '" data-dr-latest-link data-article-id="' + esc(post.id) + '">'
            +       '<h2 class="dr-latest-title" id="drLatestTitle">' + esc(post.title) + '</h2>'
            +       '<div class="dr-latest-meta">' + tagsHtml
            +           '<span class="dr-latest-date">' + esc(date) + '</span>'
            +       '</div>'
            +       '<span class="dr-latest-more">读这一篇 <i class="ri-arrow-right-line" aria-hidden="true"></i></span>'
            +   '</a>'
            + '</section>';
    }

    function statsCardHtml(posts, index) {
        cachedPostsCount = posts.length;
        var tagCount = cachedTagStats.length;
        return ''
            + '<section class="dr-card dr-stats-card" style="--dr-i:' + index + '" aria-label="小站一览">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-file-list-3-line" aria-hidden="true"></i>小站一览</span>'
            +   '</div>'
            +   '<div class="dr-stats">'
            +       '<div><strong>' + posts.length + '</strong><span>篇文章</span></div>'
            +       '<div><strong>' + tagCount + '</strong><span>个标签</span></div>'
            +       '<div><strong>2026</strong><span>始于</span></div>'
            +   '</div>'
            + '</section>';
    }

    function tagsCardHtml(index) {
        if (!cachedTagStats.length) return '';
        var chips = cachedTagStats.map(function (item) {
            var href = baseUrl() + 'tags/' + encodeURIComponent(item.name) + '/';
            return '<a class="dr-tag-chip" href="' + esc(href) + '" aria-label="查看标签 #' + esc(item.name) + ' 的文章">'
                + '<span class="dr-tag-name">#' + esc(item.name) + '</span>'
                + '<span class="dr-tag-count">' + item.count + '</span>'
                + '</a>';
        }).join('');
        return ''
            + '<section class="dr-card dr-tags-card" style="--dr-i:' + index + '" aria-label="标签">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-price-tag-3-line" aria-hidden="true"></i>标签</span>'
            +       '<span class="dr-card-side">' + cachedTagStats.length + ' 个</span>'
            +   '</div>'
            +   '<div class="dr-tags">' + chips + '</div>'
            + '</section>';
    }

    /* ==================== 卡片右键菜单（由 context-menu.js 调用） ==================== */
    function renderQuoteFields(quote) {
        var card = document.querySelector('.dr-quote');
        if (!card || !quote) return;
        var textEl = card.querySelector('.dr-quote-text p');
        if (textEl) textEl.textContent = '“' + quote.text + '”';
        var noteEl = card.querySelector('.dr-quote-note');
        if (noteEl) noteEl.innerHTML = '<span class="dr-quote-note-tag">小注</span>' + esc(quote.note);
        var keysEl = card.querySelector('[data-dr-quote-keys]');
        if (keysEl) keysEl.innerHTML = quoteKeysHtml(quote.keys);
        var refEl = card.querySelector('[data-dr-quote-ref]');
        if (refEl) refEl.textContent = '— ' + quote.source;
        var noEl = card.querySelector('[data-dr-quote-no]');
        if (noEl) noEl.textContent = 'No.' + pad2(quote.no);
    }

    function rotateQuote() {
        var info = quoteDayInfo(new Date());
        var total = QUOTES.length;
        var shift = currentQuote && currentQuote.dayNumber === info.dayNumber
            ? currentQuote.shift
            : readQuoteShift(info.dayNumber);
        writeQuoteShift(info.dayNumber, (shift + 1) % total);
        currentQuote = pickQuote();
        renderQuoteFields(currentQuote);
    }

    function weatherSummaryText() {
        if (!currentPlace) return '';
        if (!weatherData) return currentPlace.name + '（天气数据暂未取到）';
        var meta = weatherMeta(weatherData.code, weatherData.isDay);
        return currentPlace.name + '：' + meta.label + '，' + spokenTemp(weatherData.temp)
            + '，体感' + spokenTemp(weatherData.feels)
            + '，湿度' + Math.round(weatherData.humidity) + '%'
            + '，' + windText(weatherData.wind, weatherData.windDir)
            + '，今日' + tempText(weatherData.low) + '~' + tempText(weatherData.high)
            + '（' + weatherTimeText(weatherData, weatherFetchedAt) + ' 更新，Open-Meteo）';
    }

    function copyTweaksText() {
        var lines = ['最近折腾：'];
        cachedTweaks.forEach(function (item, i) {
            lines.push((i + 1) + '. ' + (item.date || '') + ' ' + (item.label || '')
                + '：' + (item.text || ''));
        });
        if (cachedTweaks.length) copyCardText(lines.join('\n'), '更新摘要已复制');
    }

    function copyTagsText() {
        if (!cachedTagStats.length) return;
        var text = cachedTagStats.map(function (item) {
            return '#' + item.name + '（' + item.count + ' 篇）';
        }).join(' · ');
        copyCardText(text, '标签列表已复制');
    }

    function navigateTo(url) {
        if (url) window.location.href = url;
    }

    /* 全站右键菜单只负责面板 / 键盘 / 夹边，这里按卡片给出专属动作。
       返回 [{ label, icon, run }]，context-menu.js 逐项接进 makeItem。
       欢迎卡返回 null，让它落回页面通用菜单。 */
    function buildContextMenu(card, target) {
        if (!card || !card.closest || !card.closest('.desktop-aside')) return null;
        var items = [];
        function add(label, icon, run) {
            items.push({ label: label, icon: icon, run: run });
        }

        if (card.classList.contains('dr-weather')) {
            add('刷新天气', 'ri-refresh-line', function () {
                if (currentPlace) loadWeather(true);
            });
            add('复制天气信息', 'ri-file-copy-line', function () {
                var summary = weatherSummaryText();
                if (summary) copyCardText(summary, '天气信息已复制');
            });
            add('更换位置…', 'ri-map-pin-line', function () { openLocPanel(); });
            add('网络重新定位', 'ri-global-line', function () { useAutoLocation(); });
            return items;
        }
        if (card.classList.contains('dr-tweaks')) {
            add('查看全部折腾', 'ri-arrow-right-line', function () {
                navigateTo(baseUrl() + 'index.html?view=tweaks');
            });
            add('复制更新摘要', 'ri-file-copy-line', function () { copyTweaksText(); });
            return items;
        }
        if (card.classList.contains('dr-latest')) {
            add('打开这篇文章', 'ri-article-line', function () {
                var link = card.querySelector('.dr-latest-link');
                if (link) link.click();
            });
            add('在新标签页打开', 'ri-external-link-line', function () {
                if (cachedLatestHref) window.open(cachedLatestHref, '_blank', 'noopener,noreferrer');
            });
            add('复制文章链接', 'ri-link', function () {
                if (cachedLatestHref) copyCardText(cachedLatestHref, '文章链接已复制');
            });
            return items;
        }
        if (card.classList.contains('dr-quote')) {
            add('换一句', 'ri-arrow-right-line', function () { rotateQuote(); });
            add('复制这句', 'ri-file-copy-line', function () {
                if (currentQuote) {
                    copyCardText('“' + currentQuote.text + '”\n— ' + currentQuote.source
                        + '\n小注：' + currentQuote.note, '今日一句已复制');
                }
            });
            return items;
        }
        if (card.classList.contains('dr-stats-card')) {
            add('打开归档', 'ri-archive-line', function () {
                navigateTo(baseUrl() + 'index.html?view=archive');
            });
            add('复制小站数据', 'ri-file-copy-line', function () {
                copyCardText('Annie 的小站：' + cachedPostsCount + ' 篇文章 · '
                    + cachedTagStats.length + ' 个标签 · 始于 2026', '小站数据已复制');
            });
            return items;
        }
        if (card.classList.contains('dr-tags-card')) {
            var chip = target && target.closest ? target.closest('.dr-tag-chip') : null;
            if (chip) {
                var href = chip.href || '';
                var nameEl = chip.querySelector('.dr-tag-name');
                var tagName = nameEl ? nameEl.textContent : '标签';
                add('打开 ' + tagName, 'ri-price-tag-3-line', function () { navigateTo(href); });
                add('复制标签链接', 'ri-link', function () {
                    if (href) copyCardText(href, '标签链接已复制');
                });
            }
            add('打开标签总览', 'ri-arrow-right-line', function () {
                navigateTo(baseUrl() + 'index.html?view=tags');
            });
            add('复制标签列表', 'ri-file-copy-line', function () { copyTagsText(); });
            return items;
        }
        return null;
    }

    /* ==================== 视图 / 视口同步 ==================== */
    function syncHomeVisibility() {
        var home = document.getElementById('view-home');
        var article = document.getElementById('view-article');
        var visible = !!(home && home.classList.contains('active-view'))
            && !(article && article.classList.contains('active'));
        document.documentElement.classList.toggle('dr-home-visible', visible);
    }

    function watchHomeVisibility() {
        syncHomeVisibility();
        if (typeof MutationObserver !== 'function') return;
        var observer = new MutationObserver(syncHomeVisibility);
        var home = document.getElementById('view-home');
        var article = document.getElementById('view-article');
        if (home) observer.observe(home, { attributes: true, attributeFilter: ['class'] });
        if (article) observer.observe(article, { attributes: true, attributeFilter: ['class'] });
    }

    function syncViewportWidth() {
        var root = document.documentElement;
        var next = root.clientWidth + 'px';
        if (root.style.getPropertyValue('--dr-vw') !== next) root.style.setProperty('--dr-vw', next);
    }

    function onViewportResize() {
        if (viewportRaf) return;
        viewportRaf = window.requestAnimationFrame(function () {
            viewportRaf = 0;
            syncViewportWidth();
        });
    }

    /* ==================== 挂载 ==================== */
    function onLatestClick(event) {
        var link = event.target && event.target.closest ? event.target.closest('[data-dr-latest-link]') : null;
        if (!link) return;
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (typeof event.button === 'number' && event.button !== 0) return;
        var id = parseInt(link.getAttribute('data-article-id'), 10);
        if (!isFinite(id)) return;
        /* 「最近更新」要在站内无刷新打开：首页卡片或文章列表里已经有一张
           绑定好 openArticle 的 .post-card，借它的 click 走同一条 SPA 路径；
           万一列表里暂时没有这张卡，就放行真链接，整页打开静态文章页。 */
        var cards = document.querySelectorAll('.post-card[data-article-id]');
        for (var i = 0; i < cards.length; i++) {
            if (parseInt(cards[i].getAttribute('data-article-id'), 10) === id) {
                event.preventDefault();
                cards[i].click();
                return;
            }
        }
    }

    function watchWeatherVisibility() {
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) return;
            if (!weatherCard.classList.contains('mobile-weather')) syncClock();
            if (weatherLoading) return;
            if (!weatherData || Date.now() - weatherFetchedAt >= WEATHER_REFRESH) loadWeather(true);
        });
    }

    function mount() {
        if (mounted) return;
        var home = document.getElementById('view-home');
        var mobile = !!(window.matchMedia && window.matchMedia('(max-width: 720px)').matches);
        if (!home || document.querySelector(mobile ? '.mobile-weather' : '.desktop-aside')) return;
        mounted = true;

        if (mobile) {
            /* 手机只插一张正常文档流里的天气摘要卡：英雄区之后、最新文章之前。
               不创建桌面左右栏，也不改 #app / 音乐模块 / 文章列表的结构。 */
            var holder = document.createElement('div');
            holder.innerHTML = weatherCardHtml(0, true);
            weatherCard = holder.firstElementChild;
            home.insertBefore(weatherCard, home.querySelector('.section-header'));
            weatherBody = weatherCard.querySelector('[data-dr-weather-body]');
            weatherStatusEl = weatherCard.querySelector('[data-dr-weather-status]');
            weatherRefreshBtn = weatherCard.querySelector('.dr-refresh');
            initWeather();
            watchWeatherVisibility();
            return;
        }

        syncViewportWidth();
        window.addEventListener('resize', onViewportResize, { passive: true });

        /* 左栏：天气 + 欢迎 + 最近折腾（最后一张只在 ≥920px 高时由 CSS 显示） */
        leftRail = document.createElement('aside');
        leftRail.className = 'desktop-aside desktop-aside--left';
        leftRail.setAttribute('aria-label', '天气、欢迎与最近折腾');
        leftRail.innerHTML = weatherCardHtml(0) + welcomeCardHtml(1) + tweaksCardHtml(2);

        weatherCard = leftRail.querySelector('.dr-weather');
        weatherBody = leftRail.querySelector('[data-dr-weather-body]');
        weatherStatusEl = leftRail.querySelector('[data-dr-weather-status]');
        weatherRefreshBtn = leftRail.querySelector('.dr-refresh');
        welcomeDateEl = leftRail.querySelector('[data-dr-date]');
        welcomeGreetingEl = leftRail.querySelector('[data-dr-greeting]');

        /* 右栏：最近更新 + 今日一句 + 小站一览 + 标签（标签只在够高时由 CSS 显示） */
        var posts = collectPosts();
        cachedTagStats = tagStatsOf(posts);
        var latest = latestPost(posts);
        var cards = [];
        var cardIndex = 0;
        if (latest) cards.push(latestCardHtml(latest, cardIndex++));
        cards.push(quoteCardHtml(cardIndex++));
        cards.push(statsCardHtml(posts, cardIndex++));
        var tagsHtml = tagsCardHtml(cardIndex++);
        if (tagsHtml) cards.push(tagsHtml);

        rightRail = document.createElement('aside');
        rightRail.className = 'desktop-aside desktop-aside--right';
        rightRail.setAttribute('aria-label', '博客动态');
        rightRail.innerHTML = cards.join('');
        rightRail.addEventListener('click', onLatestClick);

        document.body.appendChild(leftRail);
        document.body.appendChild(rightRail);

        initWeather();
        syncClock();
        watchHomeVisibility();
        watchWeatherVisibility();
    }

    window.AnnieDesktopCards = {
        mount: mount,
        buildContextMenu: buildContextMenu,
    };
})();
