/* ==================== 桌面端两侧信息卡 ====================
   在宽屏桌面的首页与各站内子页出现，由 js/page-scroll-guard.js 末尾的加载门卫
   在首屏空闲后按需加载（连同 css/desktop-cards.css）。首页卡片之外，还按当前视图
   切换一组子页卡片（详见下方「子页上下文卡片」）。首屏只有 index.html 里静态写死的骨架占位
   （.dr-skel-rail / .weather-placeholder，和首页文章骨架同帧出现、同一套扫光），
   卡片本体不写进 index.html，也不往 script.js 里塞：

   - 卡片本体不增加首屏请求；真实卡片挂载 / 加载失败 / 省流量时把静态骨架摘掉；
   - 手机首页（≤720px）只挂载文档流卡片：天气摘要卡、欢迎卡、随机一篇（列表前）
     以及站点年轮 / 最近足迹 / 快捷入口（标签云后），不创建桌面左右栏；
     721–1499px 的中间窄屏不下载本文件，导航切到别的视图时整块由 CSS 收起；
   - 天气：每次打开/回到页面都请求一次最新数据（Open-Meteo 无密钥、无跨域问题），
     localStorage 里的上次结果只用于先画出旧值、断网兜底，绝不拦截网络请求；
     页面开着时每 10 分钟自动再刷新一次，手动刷新按钮随时可用。
   - 位置：每次打开都重新请求定位。主链 GeoCN（`ip.netart.cn` → `ipv4.netart.cn`，与本地
     GeoCN.mmdb 同库，含区县，显示到区县；按顺序优先双栈入口拿 IPv6 出口结果，没有 IPv6
     才退 IPv4；两个入口不能并行竞速，否则 v4 / v6 各赢一次结果会来回变；有 GPS 精确定位
     记录时先对比两族：任一与 GPS 一致就信 GPS 记录，都不一致才 v6 优先、v4 兜底）；坐标：同地点沿用上次
      坐标（含 GPS），首次 / 换城市才用 Photon 查区县中心 → 市中心（全程只查 OSM，不借用
      别的 IP 库坐标）。GeoCN 全挂：有上次位置就保留；无则请求浏览器精确定位（拒绝 / 超时 /
      不可用才显示「点此选择位置」+ 重试，绝不回退到固定城市）。结果存 annie-weather-auto-v6；
      天气快照存 annie-weather-v3，超过 2 小时不展示。手动刷新取消在途请求立刻重发，底栏用抓取时刻。
     点地点面板可浏览器精确定位（geolocation + 反查）或搜城市（Open-Meteo geocoding，
     合并「补市字 / 原名」按城市等级排序）；手动或精确定位会记住，点「自动定位」
     可恢复并强制重新识别。

   卡片分工：
     首页左栏  天气（Open-Meteo；地点可换、每次访问实时请求）+ 欢迎卡（无菜单）
               + 随机一篇 + 最近折腾（BLOG_TWEAKS 前两条）+ 最近足迹
     首页右栏  最近更新 + 精选置顶 + 今日一句 + 小站一览 + 站点年轮 + 标签 + 快捷入口
     子页      按 data-dr-view 切换；左右侧栏各自在视口高度内滚动，不再按高度隐藏卡片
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
    var PLACE_SAVED_TTL = 10 * 60 * 1000;
    var AUTO_STORE_KEY = 'annie-weather-auto-v6';
    /* 上次浏览器精确定位（GPS）记录：长期保留，只在精确定位成功时覆盖；
       网络定位拿它当真值参考（v6 / v4 谁和它一致就信 GPS 记录）。 */
    var GPS_STORE_KEY = 'annie-weather-gps-v1';
    /* GeoCN 唯一 IP 定位来源（两个入口同一离线库，与本地 GeoCN.mmdb 同源）。
       不再接入 ip.sb / ipinfo / DB-IP 等备用库：它们对同一出口会给出不同城市。
       ip.netart.cn 是双栈入口（有 AAAA，IPv6 网络下浏览器优先走 v6，拿到 IPv6 出口结果）；
       没有 IPv6 / 该入口失败才退 ipv4.netart.cn（只有 A 记录，必为 IPv4 出口）。
       按顺序请求，不能并行竞速：v4 与 v6 在 GeoCN 里可能落到不同区县，竞速会让
       首次加载和手动重测结果随机在两者之间跳。 */
    var GEOCN_URLS = ['https://ip.netart.cn/', 'https://ipv4.netart.cn/'];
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
    var ipHintEl = null;
    var ipHintStatusEl = null;
    var ipPreciseBtn = null;
    var ipHintDismissedKey = '';
    var ipHintAnim = null;
    var ipHintToken = 0;
    var gpsPending = false;
    var welcomeDateEl = null;
    var welcomeGreetingEl = null;

    var prefs = { mode: 'auto', saved: null, lastAuto: null };
    var currentPlace = null;
    var locFailed = false;
    var locPanelOpen = false;
    var locPanelAnim = null;
    var locPanelToken = 0;
    var locSearchSeq = 0;
    var weatherData = null;
    var weatherFetchedAt = 0;
    var weatherLoading = false;
    var weatherRequestSeq = 0;
    var weatherAbort = null;
    var weatherRefreshTimer = 0;
    var clockTimer = 0;
    var calendarCardEl = null;
    var calendarViewportEl = null;
    var calendarTrackEl = null;
    var calendarReturnBtn = null;
    var calendarTimer = 0;
    var calendarClockSig = '';
    var calendarTodayKey = '';
    var calendarTodayMonthKey = '';
    var calendarAnchorMonthKey = '';
    var calendarRangeStartYear = 0;
    var calendarRangeStartMonth = 0;
    var calendarTotalMonths = 0;
    var calendarTodayIndex = 0;
    var calendarViewYear = 0;
    var calendarViewMonth = 0;
    var calendarSelectedKey = '';
    var calendarPickerOpen = false;
    var calendarPickerCloseTimer = 0;
    var calendarPickerYear = 0;
    var calendarPickerMonth = 0;
    var calendarMonthH = 254;
    var calendarGeometryMeasured = false;
    var calendarTitleH = 22;
    var calendarWeekH = 16;
    var calendarDayH = 36;
    var calendarViewH = 232;
    var calendarScrollPos = 0;
    var calendarScrollTarget = 0;
    var calendarLastWrittenScroll = -1;
    var calendarAnimRaf = 0;
    var calendarAnimLast = 0;
    var calendarRenderedStart = -1;
    var calendarRenderedEnd = -1;
    var calendarRenderedTodayCell = null;
    var calendarDayInfoCache = {};
    var viewportRaf = 0;
    var railHintRaf = 0;
    var autoSeq = 0;
    var cachedPostsCount = 0;
    var cachedTagStats = [];
    var cachedTweaks = [];
    var cachedLatest = null;
    var cachedLatestHref = '';
    var currentQuote = null;
    var QUOTE_SHIFT_KEY = 'annie-quote-shift-v1';
    var RECENT_READ_KEY = 'annie-recent-read-v1';
    var RECENT_LISTEN_KEY = 'annie-recent-listen-v1';
    var cachedRandom = null;
    var cachedPinned = [];
    var cachedYearbook = null;
    var musicWatch = null;
    var readTrackerBound = false;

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
            if (!raw || typeof raw !== 'object') return { mode: 'auto', saved: null, lastAuto: null, ts: 0 };
            var mode = (raw.mode === 'manual' || raw.mode === 'gps') ? raw.mode : 'auto';
            return {
                mode: mode,
                saved: normalizePlace(raw.saved, mode),
                lastAuto: normalizePlace(raw.lastAuto, 'ip'),
                ts: isFiniteNumber(raw.ts) ? raw.ts : 0,
            };
        } catch (error) {
            return { mode: 'auto', saved: null, lastAuto: null, ts: 0 };
        }
    }

    function writePlacePrefs(next) {
        /* ts 记这次保存时刻：手动城市 / 精确定位只在 10 分钟内打开有效，
           过期的 saved 在 initWeather 里回落为网络自动定位。 */
        var record = {
            mode: next.mode,
            saved: next.saved || null,
            lastAuto: next.lastAuto || null,
            ts: Date.now(),
        };
        prefs = record;
        try { localStorage.setItem(PLACE_STORE_KEY, JSON.stringify(record)); } catch (error) {}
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
            /* 旧版本缓存（曾用其他备用定位源，城市可能不准）清掉，避免下次打开先闪旧城市 */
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

    function writeGpsRecord(place) {
        if (!place || !validCoords(place.latitude, place.longitude)) return;
        try {
            localStorage.setItem(GPS_STORE_KEY, JSON.stringify({
                ts: Date.now(),
                place: {
                    name: String(place.name || '').slice(0, 30),
                    latitude: place.latitude,
                    longitude: place.longitude,
                    key: String(place.key || ('gps:' + place.latitude.toFixed(3) + ',' + place.longitude.toFixed(3))),
                    source: 'gps',
                },
            }));
        } catch (error) {}
    }

    function readGpsRecord() {
        try {
            var raw = JSON.parse(localStorage.getItem(GPS_STORE_KEY) || 'null');
            var place = raw ? normalizePlace(raw.place, 'gps') : null;
            if (place) {
                place.source = 'gps';
                return place;
            }
        } catch (error) {}
        /* 兼容旧数据：auto 缓存里的 GPS 结果 / place-v1 里保存的 gps 位置 */
        var auto = readAutoCache();
        if (auto && auto.place && auto.place.source === 'gps') {
            writeGpsRecord(auto.place);
            return auto.place;
        }
        var stored = readPlacePrefs();
        if (stored.mode === 'gps' && stored.saved) {
            writeGpsRecord(stored.saved);
            return stored.saved;
        }
        return null;
    }

    /* 「辽宁 · 营口 · 盖州」与「辽宁 · 营口」这类前缀一致（省 / 市 / 区县逐级）算同一地点 */
    function gpsNameMatches(placeName, gpsName) {
        var a = String(placeName || '').split(' · ').map(function (s) { return s.trim(); }).filter(Boolean);
        var b = String(gpsName || '').split(' · ').map(function (s) { return s.trim(); }).filter(Boolean);
        if (!a.length || !b.length) return false;
        var longer = a.length >= b.length ? a : b;
        var shorter = a.length >= b.length ? b : a;
        for (var i = 0; i < shorter.length; i++) {
            if (longer[i] !== shorter[i]) return false;
        }
        return true;
    }

    /* ==================== 自动定位来源链 ====================
       只走 GeoCN（ip.netart.cn → ipv4.netart.cn，同一个离线库、与本地 GeoCN.mmdb 同源，
       返回访客 IP + 省 / 市 / 区县全称，CORS *、无需 key）。GeoCN 有区县就显示到区县。
       入口按顺序试：优先双栈入口走 IPv6 出口（v6 地址前缀按区县分配，通常比省池 NAT 的
       v4 更贴近实际位置），没有 IPv6 或失败才退 IPv4 入口；不并行竞速，避免两族结果来回跳。
       有 GPS 精确定位记录（annie-weather-gps-v1）时改为同时对比两族：任一与 GPS 记录
       同名 / 同省市就信 GPS 记录（坐标用 GPS 的）；都不一致才按 v6 优先、没有 v6 再退 v4。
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

    /* GeoCN 两个入口：ip.netart.cn 是双栈（有 IPv6 时浏览器走 v6，拿到 IPv6 出口结果），
       ipv4.netart.cn 只有 A 记录（必为 IPv4 出口）。没有 GPS 记录时按顺序请求：
       先 v6 入口，失败 / 无 IPv6 才退 v4 入口；不能并行竞速，否则 v4 / v6 谁先回谁赢，
       首次加载和手动重测结果会在两套区县之间随机跳。 */
    function fetchGeoCNUrl(url) {
        return fetchJson(url, 5000).then(function (data) {
            if (!data || !data.ip) throw new Error('GeoCN 无结果');
            return data;
        });
    }

    function fetchGeoCNRaw() {
        var index = 0;
        var lastError = null;
        function next() {
            if (index >= GEOCN_URLS.length) {
                return Promise.reject(lastError || new Error('GeoCN 不可用'));
            }
            var url = GEOCN_URLS[index++];
            return fetchGeoCNUrl(url).catch(function (error) {
                lastError = error;
                return next();
            });
        }
        return next();
    }

    function geocnInfo(data) {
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
        return { name: name, ip: String(data.ip || ''), parts: parts };
    }

    function probeGeoCN(url) {
        return fetchGeoCNUrl(url).then(geocnInfo).catch(function () { return null; });
    }

    function placeFromGeocnInfo(info, lastPlace) {
        var name = info.name;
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
        if (canReuseLast) return Promise.resolve({ place: lastPlace, ip: info.ip, provider: 'geocn' });
        return geocodeGeoParts(info.parts).then(function (coords) {
            return {
                place: resultFromCoords(name, coords.latitude, coords.longitude),
                ip: info.ip,
                provider: 'geocn',
            };
        });
    }

    function fetchGeoCNPlace(lastPlace) {
        return fetchGeoCNRaw().then(function (data) {
            return placeFromGeocnInfo(geocnInfo(data), lastPlace);
        });
    }

    /* 只信 GeoCN；失败直接抛错，由上层决定保留上次位置或请求精确定位。
       绝不退到 ip.sb / ipinfo / DB-IP：同一出口它们会给出不同城市。
       有 GPS 历史记录时，同时取 v6（ip.netart.cn）与 v4（ipv4.netart.cn）两份候选：
       任一与 GPS 记录一致（同名或同省同市）就信 GPS 记录（坐标最准）；
       都不一致才按 v6 优先，没有 v6 或 v6 失败再退 v4。 */
    function detectIpPlace(lastPlace) {
        var gps = readGpsRecord();
        if (!gps) return fetchGeoCNPlace(lastPlace);
        return Promise.all([
            probeGeoCN(GEOCN_URLS[0]),
            probeGeoCN(GEOCN_URLS[1]),
        ]).then(function (list) {
            var first = list[0];
            var second = list[1];
            var v6 = first && String(first.ip).indexOf(':') >= 0 ? first : null;
            /* ip.netart.cn 在无 IPv6 的网络下返回的就是 IPv4，可当作 v4 候选的兜底 */
            var v4 = second || (first && !v6 ? first : null);
            if (!v6 && !v4) throw new Error('GeoCN 不可用');
            var v6Match = !!(v6 && gpsNameMatches(v6.name, gps.name));
            var v4Match = !!(v4 && gpsNameMatches(v4.name, gps.name));
            if (v6Match || v4Match) {
                return { place: gps, ip: (v6Match ? v6.ip : v4.ip), provider: 'geocn' };
            }
            return placeFromGeocnInfo(v6 || v4, lastPlace);
        });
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

    /* 中文城市名直接查 Open-Meteo 常排不准（同名小村 / 外省同名地会排在前面），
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

    /* 图标配色主题：晴昼 / 晴夜 / 少云 / 阴 / 雾 / 雨 / 雪 / 雷，CSS 用 [data-weather] 取色 */
    function weatherTone(meta) {
        if (!meta) return '';
        if (meta.kind === 'clear') return meta.isDay ? 'sunny' : 'night';
        if (meta.kind === 'partly') return meta.isDay ? 'partly' : 'night';
        if (meta.kind === 'cloudy' || meta.kind === 'fog'
            || meta.kind === 'rain' || meta.kind === 'snow' || meta.kind === 'thunder') {
            return meta.kind;
        }
        return 'cloudy';
    }

    function setWeatherTone(tone) {
        if (!weatherCard) return;
        if (tone) {
            if (weatherCard.getAttribute('data-weather') !== tone) weatherCard.setAttribute('data-weather', tone);
        } else if (weatherCard.hasAttribute('data-weather')) {
            weatherCard.removeAttribute('data-weather');
        }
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
            +   (mobile ? '<p class="dr-ip-hint" data-dr-ip-hint hidden><span class="dr-ip-hint-line">IP 定位信息可能不准确，建议使用<button class="dr-ip-precise" type="button" data-dr-ip-precise>精确定位</button>。<button class="dr-ip-hint-close" type="button" data-dr-ip-hint-close aria-label="关闭提示" title="关闭提示"><i class="ri-close-line" aria-hidden="true"></i></button></span><span class="dr-ip-hint-status" data-dr-ip-hint-status role="status" aria-live="polite" hidden></span></p>' : '')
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
        setWeatherTone(weatherTone(weatherMeta(data.code, data.isDay)));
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
            setWeatherTone('');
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
                setWeatherTone('');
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

    /* 手机天气摘要卡：只有网络定位（IP）得到的城市才提示「可能不准确、建议精确定位」；
       手动选择 / 精确定位 / 定位失败都不显示。桌面侧栏不渲染这个节点。
       提示下方带一行状态：点击「精确定位」后立刻显示请求 / 识别进度和失败原因，
       不再只写进收起着的位置面板里导致看起来「没反应」。 */
    function setIpHintStatus(text, busy) {
        if (!ipHintEl) return;
        if (ipHintStatusEl) {
            ipHintStatusEl.textContent = text || '';
            ipHintStatusEl.hidden = !text;
        }
        if (ipPreciseBtn) {
            ipPreciseBtn.disabled = !!busy;
            if (busy) ipPreciseBtn.setAttribute('aria-busy', 'true');
            else ipPreciseBtn.removeAttribute('aria-busy');
        }
        ipHintEl.classList.toggle('is-busy', !!busy);
    }

    function ipHintPlaceKey() {
        if (!currentPlace || currentPlace.source !== 'ip') return '';
        return String(currentPlace.key || currentPlace.name || '');
    }

    function stopIpHintAnim() {
        if (!ipHintAnim) return;
        var anim = ipHintAnim;
        ipHintAnim = null;
        try { anim.cancel(); } catch (error) {}
    }

    /* 收起 IP 提示：高度 + 淡出 + 轻微上移，结束后才写 hidden；
       重开/重新显示时用 token 作废旧回调并取消动画。 */
    function hideIpHint(animate) {
        if (!ipHintEl || ipHintEl.hidden) return;
        var token = ++ipHintToken;
        stopIpHintAnim();
        var finish = function () {
            if (token !== ipHintToken) return;
            ipHintEl.hidden = true;
            ipHintEl.classList.remove('is-closing');
            ipHintAnim = null;
            setIpHintStatus('', false);
        };
        if (!animate || locPanelMotionOff() || typeof ipHintEl.animate !== 'function') {
            finish();
            return;
        }
        var rect = ipHintEl.getBoundingClientRect();
        ipHintEl.classList.add('is-closing');
        var anim = ipHintEl.animate([
            {
                height: rect.height + 'px',
                marginTop: '7px',
                paddingTop: '7px',
                opacity: 1,
                transform: 'translateY(0)',
            },
            {
                height: '0px',
                marginTop: '0px',
                paddingTop: '0px',
                opacity: 0,
                transform: 'translateY(-4px)',
            },
        ], { duration: 200, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' });
        ipHintAnim = anim;
        anim.onfinish = finish;
        anim.oncancel = function () { if (token === ipHintToken) finish(); };
    }

    function syncIpHint() {
        if (!ipHintEl) return;
        var key = ipHintPlaceKey();
        var show = !!key && key !== ipHintDismissedKey;
        if (show) {
            if (!ipHintEl.hidden && !ipHintAnim && !ipHintEl.classList.contains('is-closing')) return;
            ipHintToken += 1;
            stopIpHintAnim();
            ipHintEl.classList.remove('is-closing');
            ipHintEl.hidden = false;
            setIpHintStatus('', false);
            return;
        }
        if (!ipHintEl.hidden && !ipHintEl.classList.contains('is-closing')) hideIpHint(true);
    }

    function updateLocPanelCurrent() {
        syncIpHint();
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
        refreshWelcomeGreeting();
    }

    function locPanelMotionOff() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function stopLocPanelAnim() {
        if (!locPanelAnim) return;
        var anim = locPanelAnim;
        locPanelAnim = null;
        try { anim.cancel(); } catch (error) {}
    }

    /* 位置面板的弹出 / 收起：桌面是浮层缩放淡入淡出，手机是在文档流内
       从 0 高度展开 / 收拢到 0 高度（同时淡入淡出、轻微位移）。
       收起动画播完再写 hidden；过程中重开由 token 作废旧回调。 */
    function closeLocPanel(focusBack) {
        if (!locPanelOpen) return;
        locPanelOpen = false;
        if (locateBtn) {
            locateBtn.setAttribute('aria-expanded', 'false');
            if (focusBack) {
                try { locateBtn.focus({ preventScroll: true }); } catch (error) { locateBtn.focus(); }
            }
        }
        if (!locPanel || locPanel.hidden) return;
        var token = ++locPanelToken;
        stopLocPanelAnim();
        locPanel.classList.remove('is-animating');
        locPanel.classList.add('is-closing');
        var finish = function () {
            if (token !== locPanelToken) return;
            locPanel.hidden = true;
            locPanel.classList.remove('is-closing', 'is-animating');
            locPanelAnim = null;
        };
        if (locPanelMotionOff() || typeof locPanel.animate !== 'function') {
            finish();
            return;
        }
        var mobileCard = !!(weatherCard && weatherCard.classList.contains('mobile-weather'));
        var anim = mobileCard
            ? locPanel.animate([
                {
                    height: locPanel.getBoundingClientRect().height + 'px',
                    marginTop: '5px',
                    paddingTop: '11px',
                    paddingBottom: '3px',
                    opacity: 1,
                    transform: 'translateY(0)',
                },
                {
                    height: '0px',
                    marginTop: '0px',
                    paddingTop: '0px',
                    paddingBottom: '0px',
                    opacity: 0,
                    transform: 'translateY(-5px)',
                },
            ], { duration: 220, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' })
            : locPanel.animate([
                { opacity: 1, transform: 'translateY(0) scale(1)' },
                { opacity: 0, transform: 'translateY(-4px) scale(0.985)' },
            ], { duration: 160, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' });
        locPanelAnim = anim;
        anim.onfinish = finish;
        anim.oncancel = function () { if (token === locPanelToken) finish(); };
    }

    function openLocPanel() {
        if (!locPanel || locPanelOpen) return;
        locPanelOpen = true;
        locPanelToken += 1;
        stopLocPanelAnim();
        locPanel.hidden = false;
        locPanel.classList.remove('is-closing', 'is-animating');
        if (locateBtn) locateBtn.setAttribute('aria-expanded', 'true');
        updateLocPanelCurrent();
        setLocMessage('');
        var mobileCard = !!(weatherCard && weatherCard.classList.contains('mobile-weather'));
        if (!locPanelMotionOff() && typeof locPanel.animate === 'function') {
            var anim;
            if (mobileCard) {
                var height = locPanel.scrollHeight;
                locPanel.classList.add('is-animating');
                anim = locPanel.animate([
                    {
                        height: '0px',
                        marginTop: '0px',
                        paddingTop: '0px',
                        paddingBottom: '0px',
                        opacity: 0,
                        transform: 'translateY(-6px)',
                    },
                    {
                        height: height + 'px',
                        marginTop: '5px',
                        paddingTop: '11px',
                        paddingBottom: '3px',
                        opacity: 1,
                        transform: 'translateY(0)',
                    },
                ], { duration: 300, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
            } else {
                anim = locPanel.animate([
                    { opacity: 0, transform: 'translateY(-5px) scale(0.985)' },
                    { opacity: 1, transform: 'translateY(0) scale(1)' },
                ], { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
            }
            locPanelAnim = anim;
            anim.onfinish = function () {
                if (locPanelAnim === anim) locPanelAnim = null;
                locPanel.classList.remove('is-animating');
            };
            anim.oncancel = function () {
                if (locPanelAnim === anim) locPanelAnim = null;
                locPanel.classList.remove('is-animating');
            };
        }
        if (locSearchInput && !mobileCard) {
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
            setWeatherTone('');
            if (weatherBody) weatherBody.innerHTML = loadingWeatherHtml();
        }
        loadWeather(true);
        if (!opts.keepPanel) closeLocPanel(true);
    }

    /* 全部来源失败且没有上次位置：不再回退固定城市，直接提示重试 / 选择城市 */
    function showLocationError() {
        currentPlace = null;
        refreshWelcomeGreeting();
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
        setWeatherTone('');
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
            setWeatherTone('');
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

        function applyDetected(result) {
            if (!mounted || seq !== autoSeq) return;
            var place = result.place;
            /* 同名（精确到区县）沿用上次对象，保留 GPS 精确坐标与已有天气缓存；
               但检测结果本身是 GPS 记录时不再替换，GPS 坐标优先 */
            if (hasLast && place.source !== 'gps' && sameAutoPlace(lastAuto.place, place)) place = lastAuto.place;
            writeAutoCache(place, result.ip);
            writePlacePrefs({ mode: 'auto', saved: null, lastAuto: place });
            /* 位置没变：之前的天气刷新已经用这个地点在跑，别再取消重来 */
            if (currentPlace && currentPlace.key === place.key) return;
            applyPlace(place);
        }
        /* 冷启动首次请求偶尔会超时 / 抖动：有缓存时不再一次失败就把旧位置
           静静留到用户手动点「网络自动定位」，后台隔 1.8 秒自动补测一次；
           同一 autoSeq 令牌，期间用户手动重测会直接作废这次补测。 */
        function detectAttempt(isRetry) {
            detectIpPlace(hasLast ? lastAuto.place : null).then(applyDetected).catch(function () {
                if (!mounted || seq !== autoSeq) return;
                if (hasLast) {
                    if (!isRetry && navigator.onLine !== false) {
                        window.setTimeout(function () {
                            if (!mounted || seq !== autoSeq || navigator.onLine === false) return;
                            detectAttempt(true);
                        }, 1800);
                    }
                    return;
                }
                requestPreciseFallback(seq);
            });
        }
        detectAttempt(false);
    }

    function geolocationErrorText(error) {
        if (error && error.code === 1) return '没有获得定位权限，请在浏览器地址栏允许后重试';
        if (error && error.code === 3) return '定位超时，请稍后重试';
        return '暂时获取不到当前位置，请重试';
    }

    /* 全部 IP 来源失败且没有上次位置：不再回退固定城市，改为请求浏览器精确定位。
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
        setWeatherTone('');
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
                writeGpsRecord(place);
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
        if (gpsPending) return;
        if (!navigator.geolocation) {
            setLocMessage('这个浏览器不支持精确定位');
            setIpHintStatus('这个浏览器不支持精确定位');
            return;
        }
        if (window.isSecureContext === false) {
            setLocMessage('精确定位需要 HTTPS 或 localhost 打开本站');
            setIpHintStatus('当前不是 HTTPS 连接，浏览器不允许精确定位');
            return;
        }
        gpsPending = true;
        setLocMessage('正在请求浏览器定位…');
        setIpHintStatus('正在请求浏览器定位…', true);
        navigator.geolocation.getCurrentPosition(function (position) {
            var lat = Number(position.coords.latitude);
            var lon = Number(position.coords.longitude);
            if (!validCoords(lat, lon)) {
                gpsPending = false;
                setLocMessage('定位结果无效，请重试');
                setIpHintStatus('定位结果无效，请重试');
                return;
            }
            setLocMessage('已获取坐标，正在识别城市…');
            setIpHintStatus('已获取坐标，正在识别城市…', true);
            reversePlaceName(lat, lon).then(function (name) {
                if (!mounted) return;
                gpsPending = false;
                setIpHintStatus('', false);
                var place = {
                    name: name,
                    latitude: lat,
                    longitude: lon,
                    key: 'gps:' + lat.toFixed(3) + ',' + lon.toFixed(3),
                    source: 'gps',
                };
                writeGpsRecord(place);
                writePlacePrefs({ mode: 'gps', saved: place, lastAuto: prefs.lastAuto });
                applyPlace(place);
            });
        }, function (error) {
            gpsPending = false;
            var text = geolocationErrorText(error);
            setLocMessage(text);
            setIpHintStatus(text);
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
        ipHintEl = weatherCard.querySelector('[data-dr-ip-hint]');
        ipHintStatusEl = weatherCard.querySelector('[data-dr-ip-hint-status]');
        ipPreciseBtn = weatherCard.querySelector('[data-dr-ip-precise]');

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
        /* 移动端 IP 提示里的「精确定位」直接触发浏览器精确定位，不用先展开面板 */
        if (ipPreciseBtn) ipPreciseBtn.addEventListener('click', function () { useGpsLocation(); });
        /* 提示末尾的 ×：带收起动画关掉这条提示（同一 IP 地点本次页面内不再弹，换地点再出现） */
        var ipHintClose = weatherCard.querySelector('[data-dr-ip-hint-close]');
        if (ipHintClose) ipHintClose.addEventListener('click', function () {
            ipHintDismissedKey = ipHintPlaceKey();
            hideIpHint(true);
        });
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
        var savedMode = prefs.mode === 'manual' || prefs.mode === 'gps';
        var savedFresh = savedMode && !!prefs.saved
            && isFiniteNumber(prefs.ts) && prefs.ts > 0
            && Date.now() - prefs.ts <= PLACE_SAVED_TTL;
        if (savedFresh) {
            applyPlace(prefs.saved, { keepPanel: true });
        } else {
            /* 手动 / 精确定位只在 10 分钟内有效；过期就回落到网络自动定位 */
            if (savedMode) {
                writePlacePrefs({ mode: 'auto', saved: null, lastAuto: prefs.lastAuto });
            }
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
    /* 地点名第一段就是省份（如「省 · 市 · 区」里的第一段） */
    function placeProvince() {
        if (!currentPlace) return '';
        var first = String(currentPlace.name || '').split(' · ')[0].trim();
        if (!first || first === '我的位置' || first.length > 8) return '';
        return shortRegion(first);
    }

    function greetingForHour(hour, province) {
        var base;
        if (hour < 5) base = '夜深了';
        else if (hour < 9) base = '早上好';
        else if (hour < 12) base = '上午好';
        else if (hour < 14) base = '中午好';
        else if (hour < 18) base = '下午好';
        else base = '晚上好';
        if (!province) return base + '，欢迎来坐坐';
        /* 省名内部用 WORD JOINER 连住，窄侧栏换行时不会把省名拆成两行 */
        var region = String(province).split('').join('\u2060');
        return base + '，欢迎' + region + '的朋友';
    }

    function welcomeCopy(now) {
        var date = now || new Date();
        return {
            date: pad2(date.getMonth() + 1) + '.' + pad2(date.getDate()) + ' ' + WEEKDAYS[date.getDay()],
            greeting: greetingForHour(date.getHours(), placeProvince()),
        };
    }

    function refreshWelcomeGreeting() {
        if (!welcomeGreetingEl) return;
        var next = greetingForHour(new Date().getHours(), placeProvince());
        if (welcomeGreetingEl.textContent !== next) welcomeGreetingEl.textContent = next;
    }

    function welcomeCardHtml(index, mobile) {
        var copy = welcomeCopy();
        return ''
            + '<section class="dr-card dr-welcome' + (mobile ? ' mobile-welcome' : '') + '" style="--dr-i:' + index + '" aria-labelledby="drWelcomeTitle">'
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

    /* ==================== 日历与时间卡（右侧，按秒刷新；可翻年 / 月，含农历、节气、节日） ==================== */
    /* 农历年表 1900–2100：低 4 位闰月、0x10000 闰月大小、0x8000 起各月大小 */
    var LUNAR_INFO = [
        0x04bd8,0x04ae0,0x0a570,0x054d5,0x0d260,0x0d950,0x16554,0x056a0,0x09ad0,0x055d2,
        0x04ae0,0x0a5b6,0x0a4d0,0x0d250,0x1d255,0x0b540,0x0d6a0,0x0ada2,0x095b0,0x14977,
        0x04970,0x0a4b0,0x0b4b5,0x06a50,0x06d40,0x1ab54,0x02b60,0x09570,0x052f2,0x04970,
        0x06566,0x0d4a0,0x0ea50,0x16a95,0x05ad0,0x02b60,0x186e3,0x092e0,0x1c8d7,0x0c950,
        0x0d4a0,0x1d8a6,0x0b550,0x056a0,0x1a5b4,0x025d0,0x092d0,0x0d2b2,0x0a950,0x0b557,
        0x06ca0,0x0b550,0x15355,0x04da0,0x0a5b0,0x14573,0x052b0,0x0a9a8,0x0e950,0x06aa0,
        0x0aea6,0x0ab50,0x04b60,0x0aae4,0x0a570,0x05260,0x0f263,0x0d950,0x05b57,0x056a0,
        0x096d0,0x04dd5,0x04ad0,0x0a4d0,0x0d4d4,0x0d250,0x0d558,0x0b540,0x0b6a0,0x195a6,
        0x095b0,0x049b0,0x0a974,0x0a4b0,0x0b27a,0x06a50,0x06d40,0x0af46,0x0ab60,0x09570,
        0x04af5,0x04970,0x064b0,0x074a3,0x0ea50,0x06b58,0x05ac0,0x0ab60,0x096d5,0x092e0,
        0x0c960,0x0d954,0x0d4a0,0x0da50,0x07552,0x056a0,0x0abb7,0x025d0,0x092d0,0x0cab5,
        0x0a950,0x0b4a0,0x0baa4,0x0ad50,0x055d9,0x04ba0,0x0a5b0,0x15176,0x052b0,0x0a930,
        0x07954,0x06aa0,0x0ad50,0x05b52,0x04b60,0x0a6e6,0x0a4e0,0x0d260,0x0ea65,0x0d530,
        0x05aa0,0x076a3,0x096d0,0x04afb,0x04ad0,0x0a4d0,0x1d0b6,0x0d250,0x0d520,0x0dd45,
        0x0b5a0,0x056d0,0x055b2,0x049b0,0x0a577,0x0a4b0,0x0aa50,0x1b255,0x06d20,0x0ada0,
        0x14b63,0x09370,0x049f8,0x04970,0x064b0,0x168a6,0x0ea50,0x06b20,0x1a6c4,0x0aae0,
        0x092e0,0x0d2e3,0x0c960,0x0d557,0x0d4a0,0x0da50,0x05d55,0x056a0,0x0a6d0,0x055d4,
        0x052d0,0x0a9b8,0x0a950,0x0b4a0,0x0b6a6,0x0ad50,0x055a0,0x0aba4,0x0a5b0,0x052b0,
        0x0b273,0x06930,0x07337,0x06aa0,0x0ad50,0x14b55,0x04b60,0x0a570,0x054e4,0x0d160,
        0x0e968,0x0d520,0x0daa0,0x16aa6,0x056d0,0x04ae0,0x0a9d4,0x0a2d0,0x0d150,0x0f252,
        0x0d520
    ];
    var LUNAR_DAY_NAMES = ['初一', '初二', '初三', '初四', '初五', '初六', '初七', '初八', '初九', '初十',
        '十一', '十二', '十三', '十四', '十五', '十六', '十七', '十八', '十九', '二十',
        '廿一', '廿二', '廿三', '廿四', '廿五', '廿六', '廿七', '廿八', '廿九', '三十'];
    var LUNAR_MONTH_NAMES = ['正', '二', '三', '四', '五', '六', '七', '八', '九', '十', '冬', '腊'];
    var LUNAR_FESTIVALS = {
        '1-1': '春节', '1-15': '元宵', '2-2': '龙抬头', '5-5': '端午', '7-7': '七夕',
        '7-15': '中元', '8-15': '中秋', '9-9': '重阳', '12-8': '腊八', '12-23': '小年',
    };
    var SOLAR_FESTIVALS = {
        '1-1': '元旦', '2-14': '情人节', '3-8': '妇女节', '3-12': '植树节', '4-1': '愚人节',
        '5-1': '劳动节', '5-4': '青年节', '5-12': '护士节', '6-1': '儿童节', '7-1': '建党节',
        '8-1': '建军节', '9-10': '教师节', '10-1': '国庆节', '10-31': '万圣夜',
        '12-24': '平安夜', '12-25': '圣诞节',
    };
    var SOLAR_TERM_NAMES = ['小寒', '大寒', '立春', '雨水', '惊蛰', '春分', '清明', '谷雨',
        '立夏', '小满', '芒种', '夏至', '小暑', '大暑', '立秋', '处暑',
        '白露', '秋分', '寒露', '霜降', '立冬', '小雪', '大雪', '冬至'];
    /* 1900–2100 每年 24 个节气日：基 36 单字符表示 1–31 日 */
    var SOLAR_TERM_DATA = '6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j6l6l6m7m8o8o8o9o8n8n6l5k7m6l7m7m8o9o9o9o8n8n7l5k6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j6l6l6m6m8o8o8o9o8n8n6l5k7m6l7m7m8o9o9o9o8n8n7l5k6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m'
        + '6l5j6l6l6m6m8o8o8o9o8n8n6l5k7m6l7m7m8o9o9o9o8n8n7l5k6l5k6l6m7n8n8n9o8m7m6k4j6l5l6m6m8n8o8n9o8n8m6l4j6l5l6m6m8o8o8o9o8n8n6l5k6m6l6m7m8o8o9o9o8n8n6l5k6l5k6l6m7n8n8n8o8m7m6k4j6l5l6l6m8n8o8n9o8n8m6l4j6l5l6m6m8o8o8o9o8n8m6l5k6m6l6m7m8o8o9o9o8n8n'
        + '6l5k6l5k6l6m7n8n8n8o8m7m6k4j6l5k6l6m8n8o8n9o8n7m6l4j6l5l6m6m8o8o8o9o8n8m6l5j6l6l6m7m8o8o9o9o8n8n6l5k6l5k6l6m7n8n8n8o8m7m6k4j6l5k6l6m8n8o8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j6l6l6m7m8o8o9o9o8n8n6l5k6l5k6l6m7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m'
        + '6l4j6l5l6m6m8n8o8o9o8n8m6l5j6l6l6m7m8o8o8o9o8n8n6l5k6l5k6l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j6l6l6m6m8o8o8o9o8n8n6l5k6l5k6l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j6l6l6m6m8o8o8o9o8n8n'
        + '6l5k6l5k6l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j6l6l6m6m8o8o8o9o8n8n6l5k6l5k5l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n8o8m7m6k4j6l5l6m6m8n8o8n9o8n8m6l4j6l5l6m6m8o8o8o9o8n8n6l5k5l5k5l6l7n7n8n8n7m7m5k4j6l5k6l6m7n8n8n8o8m7m'
        + '6k4j6l5k6l6m8n8o8n9o8n8m6l4j6l5l6m6m8o8o8o9o8n8n6l5k5l5k5l6l7n7n8n8n7m7m5k4j6l5k6l6m7n8n8n8o8m7m6k4j6l5k6l6m8n8o8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5k5k5k5l6l7n7n8n8n7m7m5k4j6l5k6l6m7n8n8n8o8m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m'
        + '6l5j5k5k5l6l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j5k5k5l6l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j5k5k5l5l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8n7m7m'
        + '6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8o9o8n8m6l5j5k5k5l5l7n7n7n8n7m7m5k4j6l5k5l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j6l5l6m6m8n8o8n9o8n8m6l5j5k4k5l5l7n7n7n8n7m7m5k4j6l5k5l6l7n7n8n8n7m7m6k4j6l5k6l6m7n8n8n8o8n7m6k4j6l5l6l6m8n8o8n9o8n8m'
        + '6l5j5k4k5l5l7n7n7n8n7m7m5k4j6l5k5l6l7n7n8n8n7m7m6k4j6l5k6l6m7n8n8n8o8m7m6k4j6l5k6l6m8n8o8n9o8n8m6l4j5k4k5l5l7m7n7n8n7m7m5k4j5l5k5l6l7n7n8n8n7m7m5k4j6l5k6l6m7n8n8n8o8m7m6k4j6l5k6l6m7n8o8n9o8n7m6l4j5k4k5l5l7m7n7n8n7m7l5k4j5k5k5l6l7n7n7n8n7m7m'
        + '5k4j6l5k6l6l7n8n8n8o8m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l6l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m'
        + '6l4j5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j6l5k5l6l7n7n8n8n7m7m6k4j6l5k6l6m7n8n8n9o8n7m6l4j5k4k5l5l7m7n7m8n7m7l5k4i5k4k5l5l7n7n7n8n7m7m'
        + '5k4j6l5k5l6l7n7n8n8n7m7m6k4j6l5k6l6m7n8n8n8o8n7m6l4j5k4k5k5l7m7n7m8n7m7l5k4i5k4k5l5l7m7n7n8n7m7m5k4j6l5k5l6l7n7n8n8n7m7m6k4j6l5k6l6m7n8n8n8o8m7m6k4j5k4j5k5l7m7n7m8n7m7l5k3i5k4k5l5l7m7n7n8n7m7m5k4j5l5k5l6l7n7n8n8n7m7m5k4j6l5k6l6l7n8n8n8o8m7m'
        + '6k4j5k4j5k5l6m7m7m8n7m7l5k3i5k4k5l5l7m7n7n8n7m7l5k4j5k5k5l6l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8o8m7m6k4j5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8n7m7m6k4j5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l'
        + '5k4i5k5k5l5l7n7n7n8n7m7m5k4j6l5k6l6l7n8n8n8n7m7m6k4j5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j6l5k5l6l7n7n8n8n7m7m6k4j5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j6l5k5l6l7n7n8n8n7m7m'
        + '6k4j5k4j5k5l6m7m7m8n7m6l5k3i5k4k5k5l7m7n7m8n7m7l5k4i5k4k5l5l7n7n7n8n7m7m5k4j6l5k5l6l7n7n8n8n7m7m6k4j5k4j5k5l6m7m7m7n7m6l5k3i5k4j5k5l7m7n7m8n7m7l5k4i5k4k5l5l7m7n7n8n7m7m5k4j6l5k5l6l7n7n8n8n7m7m6k4j5k4j5k5k6m7m7m7n7l6l5j3i5k4j5k5l6m7m7m8n7m7l'
        + '5k3i5k4k5l5l7m7n7n8n7m7m5k4j5k5k5l6l7n7n7n8n7m7m5k4j5k4j5k5k6m7m7m7n7l6l5j3i5k4j5k5l6m7m7m8n7m7l5k3i5k4k5l5l7m7n7n8n7m7m5k4j5k5k5l5l7n7n7n8n7m7m5k4j5k4j5k5k6m7m7m7n7l6l5j3i5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l5k4j5k5k5l5l7n7n7n8n7m7m'
        + '5k4j5k4j5k5k6m7m7m7m6l6l5j3i5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j5k4j5k5k6m7m7m7m6l6l5j3i5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j5k4j4k5k6m6m7m7m6l6l5j3i5k4j5k5l6m7m7m8n7m6l'
        + '5k3i5k4k5k5l7m7n7m8n7m7l5k4i5k5k5l5l7n7n7n8n7m7m5k4j5k4j4k5k6m6m7m7m6l6l5j3i5k4j5k5l6m7m7m7n7m6l5k3i5k4k5k5l7m7n7m8n7m7l5k4i5k4k5l5l7m7n7n8n7m7m5k4j5k4j4k5k6m6m7m7m6l6l5j3i5k4j5k5l6m7m7m7n7m6l5k3i5k4j5k5l6m7n7m8n7m7l5k4i5k4k5l5l7m7n7n8n7m7m'
        + '5k4j5k4j4k5k6m6m7m7m6l6l5j3i5k4j5k5k6m7m7m7n7l6l5k3i5k4j5k5l6m7m7m8n7m7l5k3i5k4k5l5l7m7n7n8n7m7m5k4j4j4j4k5k6m6m6m7m6l6l4j3i5k4j5k5k6m7m7m7n7l6l5j3i5k4j5k5l6m7m7m8n7m7l5k3i5k4k5l5l7m7n7n8n7m7m5k4j4j4j4k4k6m6m6m7m6l6l4j3i5k4j5k5k6m7m7m7n7l6l'
        + '5j3i5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l5k4j4j4j4k4k6m6m6m7m6l6l4j3i5k4j5k5k6m7m7m7m6l6l5j3i5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l5k4i4j4j4k4k6m6m6m7m6l6l4j3i5k4j5k5k6m6m7m7m6l6l5j3i5k4j5k5l6m7m7m8n7m6l5k3i5k4k5l5l7m7n7n8n7m7l'
        + '5k4i5k5k5l5l7n7n7n8n7m7m';

    function lunarLeapMonth(year) { return LUNAR_INFO[year - 1900] & 0xf; }
    function lunarLeapDays(year) {
        if (!lunarLeapMonth(year)) return 0;
        return (LUNAR_INFO[year - 1900] & 0x10000) ? 30 : 29;
    }
    function lunarMonthDays(year, month) {
        return (LUNAR_INFO[year - 1900] & (0x10000 >> month)) ? 30 : 29;
    }
    function lunarYearDays(year) {
        var sum = 348;
        for (var i = 0x8000; i > 0x8; i >>= 1) {
            if (LUNAR_INFO[year - 1900] & i) sum += 1;
        }
        return sum + lunarLeapDays(year);
    }
    function solarToLunar(year, month, day) {
        if (year < 1900 || year > 2100) return null;
        if (year === 1900 && month === 1 && day < 31) return null;
        var offset = Math.round((Date.UTC(year, month - 1, day) - Date.UTC(1900, 0, 31)) / 86400000);
        var i = 1900;
        var temp = 0;
        for (; i < 2101 && offset > 0; i += 1) {
            temp = lunarYearDays(i);
            offset -= temp;
        }
        if (offset < 0) { offset += temp; i -= 1; }
        var lunarYear = i;
        var leap = lunarLeapMonth(lunarYear);
        var isLeap = false;
        var m = 1;
        for (m = 1; m < 13 && offset > 0; m += 1) {
            if (leap > 0 && m === leap + 1 && !isLeap) {
                m -= 1;
                isLeap = true;
                temp = lunarLeapDays(lunarYear);
            } else {
                temp = lunarMonthDays(lunarYear, m);
            }
            if (isLeap && m === leap + 1) isLeap = false;
            offset -= temp;
        }
        if (offset === 0 && leap > 0 && m === leap + 1) {
            if (isLeap) {
                isLeap = false;
            } else {
                isLeap = true;
                m -= 1;
            }
        }
        if (offset < 0) { offset += temp; m -= 1; }
        var days = isLeap ? lunarLeapDays(lunarYear) : lunarMonthDays(lunarYear, m);
        return { year: lunarYear, month: m, day: offset + 1, isLeap: isLeap, monthDays: days };
    }
    function decodeTermDay(ch) {
        if (!ch) return 0;
        var code = ch.charCodeAt(0);
        return code <= 57 ? code - 48 : code - 87;
    }
    function solarTermOf(year, month, day) {
        if (year < 1900 || year > 2100) return '';
        var pos = (year - 1900) * 24 + (month - 1) * 2;
        if (decodeTermDay(SOLAR_TERM_DATA.charAt(pos)) === day) return SOLAR_TERM_NAMES[(month - 1) * 2];
        if (decodeTermDay(SOLAR_TERM_DATA.charAt(pos + 1)) === day) return SOLAR_TERM_NAMES[(month - 1) * 2 + 1];
        return '';
    }
    function nthWeekdayOfMonth(year, month, weekday, nth) {
        var first = new Date(year, month - 1, 1).getDay();
        return 1 + (weekday - first + 7) % 7 + (nth - 1) * 7;
    }
    function solarFestivalOf(year, month, day) {
        var fixed = SOLAR_FESTIVALS[month + '-' + day];
        if (fixed) return fixed;
        if (month === 5 && day === nthWeekdayOfMonth(year, month, 0, 2)) return '母亲节';
        if (month === 6 && day === nthWeekdayOfMonth(year, month, 0, 3)) return '父亲节';
        if (month === 11 && day === nthWeekdayOfMonth(year, month, 4, 4)) return '感恩节';
        return '';
    }
    function lunarDayLabel(lunar) {
        if (!lunar) return '';
        if (lunar.day === 1) {
            return (lunar.isLeap ? '闰' : '') + LUNAR_MONTH_NAMES[lunar.month - 1] + '月';
        }
        return LUNAR_DAY_NAMES[lunar.day - 1] || '';
    }
    function calendarDayInfo(year, month, day) {
        var lunar = solarToLunar(year, month, day);
        var lunarFest = '';
        if (lunar && !lunar.isLeap) {
            lunarFest = LUNAR_FESTIVALS[lunar.month + '-' + lunar.day] || '';
            if (!lunarFest && lunar.month === 12 && lunar.day === lunar.monthDays) lunarFest = '除夕';
        }
        var solarFest = solarFestivalOf(year, month, day);
        var term = solarTermOf(year, month, day);
        var label = lunarFest || solarFest || term || lunarDayLabel(lunar);
        return {
            lunar: lunar,
            label: label,
            holiday: !!(lunarFest || solarFest),
            term: term,
        };
    }
    function calendarDayAria(year, month, day, info) {
        var date = new Date(year, month - 1, day);
        var text = year + '年' + month + '月' + day + '日 ' + WEEKDAYS[date.getDay()];
        if (info.lunar) {
            text += '，农历' + (info.lunar.isLeap ? '闰' : '') + LUNAR_MONTH_NAMES[info.lunar.month - 1]
                + '月' + LUNAR_DAY_NAMES[info.lunar.day - 1];
        }
        if (info.term) text += '，' + info.term;
        if (info.holiday) text += '，' + info.label;
        return text;
    }
    function calendarDateKey(date) {
        return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate());
    }
    function calendarViewLabel() {
        return calendarViewYear + '.' + pad2(calendarViewMonth + 1);
    }
    function calendarViewAria() {
        return calendarViewYear + ' 年 ' + (calendarViewMonth + 1) + ' 月';
    }
    function calendarDateLabel(date) {
        return (date.getMonth() + 1) + ' 月 ' + date.getDate() + ' 日 · ' + WEEKDAYS[date.getDay()];
    }
    function calendarFullText(date) {
        return date.getFullYear() + '-' + pad2(date.getMonth() + 1) + '-' + pad2(date.getDate())
            + ' ' + pad2(date.getHours()) + ':' + pad2(date.getMinutes()) + ':' + pad2(date.getSeconds())
            + ' ' + WEEKDAYS[date.getDay()];
    }
    /* ==================== 日历连续滚动列表（月度块虚拟化，范围：今天前后各 120 个月） ==================== */
    function calendarDayInfoCached(year, month, day) {
        var key = year + '-' + month + '-' + day;
        var hit = calendarDayInfoCache[key];
        if (!hit) {
            hit = calendarDayInfo(year, month, day);
            calendarDayInfoCache[key] = hit;
        }
        return hit;
    }
    function calendarInitRange(now) {
        var y = now.getFullYear();
        var m = now.getMonth();
        var start = new Date(y, m - 120, 1);
        calendarRangeStartYear = start.getFullYear();
        calendarRangeStartMonth = start.getMonth();
        calendarTotalMonths = 241;
        calendarTodayIndex = 120;
        calendarTodayKey = calendarDateKey(now);
        calendarTodayMonthKey = y + '-' + pad2(m + 1);
        calendarAnchorMonthKey = calendarTodayMonthKey;
    }
    function calendarMonthAt(index) {
        var d = new Date(calendarRangeStartYear, calendarRangeStartMonth + index, 1);
        return { year: d.getFullYear(), month: d.getMonth() };
    }
    function calendarEndYear() {
        return calendarMonthAt(calendarTotalMonths - 1).year;
    }
    function calendarIndexFor(year, month) {
        return (year - calendarRangeStartYear) * 12 + (month - calendarRangeStartMonth);
    }
    function calendarMonthBlockHtml(index) {
        var ym = calendarMonthAt(index);
        var year = ym.year;
        var month0 = ym.month;
        var monthKey = year + '-' + pad2(month0 + 1);
        var monthLabel = year + ' 年 ' + (month0 + 1) + ' 月';
        var offset = (new Date(year, month0, 1).getDay() + 6) % 7;
        var start = new Date(year, month0, 1 - offset);
        var todayKey = calendarTodayKey || calendarDateKey(new Date());
        var heads = ['一', '二', '三', '四', '五', '六', '日'];
        var out = '<div class="dr-cal-mblock" data-dr-cal-mblock="' + monthKey + '" style="top:' + (index * calendarMonthH) + 'px">'
            + '<div class="dr-cal-mtitle">' + esc(monthLabel) + '</div>'
            + '<div class="dr-cal-weekrow" aria-hidden="true">';
        var h;
        for (h = 0; h < 7; h += 1) {
            out += '<span class="dr-cal-week' + (h >= 5 ? ' is-weekend' : '') + '">' + heads[h] + '</span>';
        }
        out += '</div><div class="dr-cal-days" role="group" aria-label="' + esc(monthLabel + '日历') + '">';
        for (var i = 0; i < 42; i += 1) {
            var cur = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
            var y = cur.getFullYear();
            var m = cur.getMonth() + 1;
            var d = cur.getDate();
            var key = calendarDateKey(cur);
            var isOther = y !== year || m - 1 !== month0;
            var isToday = !isOther && key === todayKey;
            var info = calendarDayInfoCached(y, m, d);
            var cls = 'dr-cal-day';
            if (isOther) cls += ' is-other';
            if (isToday) cls += ' is-today';
            if (!isOther && !isToday && key === calendarSelectedKey) cls += ' is-selected';
            if (info.holiday) cls += ' is-holiday';
            else if (info.term) cls += ' is-term';
            var aria = calendarDayAria(y, m, d, info);
            out += '<button class="' + cls + '" type="button" data-dr-cal-day="' + key + '"'
                + (isToday ? ' aria-current="date"' : '')
                + (isOther ? ' tabindex="-1"' : '')
                + ' aria-label="' + esc(aria) + '" title="' + esc(aria) + '">'
                +   '<span class="dr-cal-num">' + d + '</span>'
                +   '<span class="dr-cal-lbl">' + esc(info.label) + '</span>'
                + '</button>';
        }
        return out + '</div></div>';
    }
    function calendarYearOptionsHtml(selected) {
        var out = '';
        var endYear = calendarEndYear();
        for (var y = calendarRangeStartYear; y <= endYear; y += 1) {
            out += '<option value="' + y + '"' + (y === selected ? ' selected' : '') + '>' + y + '</option>';
        }
        return out;
    }
    function calendarCardHtml(index) {
        var now = new Date();
        calendarInitRange(now);
        calendarViewYear = now.getFullYear();
        calendarViewMonth = now.getMonth();
        calendarSelectedKey = '';
        calendarClockSig = '';
        calendarPickerYear = calendarViewYear;
        calendarPickerMonth = calendarViewMonth;
        calendarRenderedStart = -1;
        calendarRenderedEnd = -1;
        calendarRenderedTodayCell = null;
        calendarViewportEl = null;
        calendarTrackEl = null;
        calendarReturnBtn = null;
        var hh = pad2(now.getHours());
        var mm = pad2(now.getMinutes());
        var ss = pad2(now.getSeconds());
        var monthBtns = '';
        for (var m = 1; m <= 12; m += 1) {
            var active = m === calendarViewMonth + 1;
            monthBtns += '<button class="dr-cal-month' + (active ? ' is-active' : '') + '" type="button"'
                + ' data-dr-cal-month-pick="' + m + '" aria-pressed="' + (active ? 'true' : 'false') + '">' + m + ' 月</button>';
        }
        return ''
            + '<section class="dr-card dr-calendar" style="--dr-i:' + index + '" aria-label="日历与时间">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-calendar-line" aria-hidden="true"></i>日历</span>'
            +       '<div class="dr-cal-nav">'
            +           '<button class="dr-cal-arrow" type="button" data-dr-cal-prev aria-label="上个月" title="上个月"><i class="ri-arrow-left-s-line" aria-hidden="true"></i></button>'
            +           '<button class="dr-cal-ym" type="button" data-dr-cal-ym data-dr-cal-jump aria-haspopup="dialog" aria-expanded="false" aria-controls="drCalPicker" title="选择年月">' + calendarViewLabel() + '</button>'
            +           '<button class="dr-cal-arrow" type="button" data-dr-cal-next aria-label="下个月" title="下个月"><i class="ri-arrow-right-s-line" aria-hidden="true"></i></button>'
            +       '</div>'
            +   '</div>'
            +   '<div class="dr-cal-clock">'
            +       '<div class="dr-cal-clock-main">'
            +           '<time class="dr-cal-time" data-dr-cal-time datetime="' + now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) + 'T' + hh + ':' + mm + ':' + ss + '"><span data-dr-cal-hm>' + hh + ':' + mm + '</span><span class="dr-cal-sec" data-dr-cal-sec>:' + ss + '</span></time>'
            +           '<span class="dr-cal-date" data-dr-cal-date>' + esc(calendarDateLabel(now)) + '</span>'
            +       '</div>'
            +       '<button class="dr-cal-return" type="button" data-dr-cal-return hidden>回到今日</button>'
            +   '</div>'
            +   '<div class="dr-cal-picker" id="drCalPicker" data-dr-cal-picker role="dialog" aria-label="选择年月" hidden>'
            +       '<div class="dr-cal-picker-row">'
            +           '<button class="dr-cal-arrow" type="button" data-dr-cal-year-prev aria-label="上一年" title="上一年"><i class="ri-arrow-left-s-line" aria-hidden="true"></i></button>'
            +           '<select class="dr-cal-year" data-dr-cal-year aria-label="选择年份">' + calendarYearOptionsHtml(calendarViewYear) + '</select>'
            +           '<button class="dr-cal-arrow" type="button" data-dr-cal-year-next aria-label="下一年" title="下一年"><i class="ri-arrow-right-s-line" aria-hidden="true"></i></button>'
            +       '</div>'
            +       '<div class="dr-cal-months">' + monthBtns + '</div>'
            +       '<button class="dr-cal-today-btn" type="button" data-dr-cal-today>回到今日</button>'
            +   '</div>'
            +   '<div class="dr-cal-stage" data-dr-cal-stage>'
            +       '<div class="dr-cal-viewport" data-dr-cal-viewport role="group" aria-label="日历日期列表">'
            +           '<div class="dr-cal-track" data-dr-cal-track></div>'
            +       '</div>'
            +   '</div>'
            + '</section>';
    }
    function calendarSyncPickerMonths() {
        if (!calendarCardEl) return;
        var select = calendarCardEl.querySelector('[data-dr-cal-year]');
        if (select && select.value !== String(calendarPickerYear)) select.value = String(calendarPickerYear);
        var months = calendarCardEl.querySelectorAll('[data-dr-cal-month-pick]');
        for (var i = 0; i < months.length; i += 1) {
            var m0 = Number(months[i].getAttribute('data-dr-cal-month-pick')) - 1;
            var idx = calendarIndexFor(calendarPickerYear, m0);
            var valid = idx >= 0 && idx < calendarTotalMonths;
            var active = valid && m0 === calendarPickerMonth;
            if (months[i].disabled !== !valid) months[i].disabled = !valid;
            if (months[i].classList.contains('is-active') !== active) months[i].classList.toggle('is-active', active);
            months[i].setAttribute('aria-pressed', active ? 'true' : 'false');
        }
        var prevYearBtn = calendarCardEl.querySelector('[data-dr-cal-year-prev]');
        var nextYearBtn = calendarCardEl.querySelector('[data-dr-cal-year-next]');
        if (prevYearBtn) prevYearBtn.disabled = calendarPickerYear <= calendarRangeStartYear;
        if (nextYearBtn) nextYearBtn.disabled = calendarPickerYear >= calendarEndYear();
    }
    function calendarClampPickerMonth(year, month) {
        var lo = 0;
        var hi = 11;
        while (lo < 11 && calendarIndexFor(year, lo) < 0) lo += 1;
        while (hi > 0 && calendarIndexFor(year, hi) >= calendarTotalMonths) hi -= 1;
        return Math.max(lo, Math.min(hi, month));
    }
    function syncCalendarPicker() {
        calendarPickerYear = calendarViewYear;
        calendarPickerMonth = calendarViewMonth;
        calendarSyncPickerMonths();
    }
    function calendarViewHeight() {
        return (calendarViewportEl && calendarViewportEl.clientHeight) || calendarViewH || 232;
    }
    function calendarMaxScroll() {
        if (!calendarMonthH || !calendarTotalMonths) return 0;
        return Math.max(0, calendarTotalMonths * calendarMonthH - calendarViewHeight());
    }
    function calendarClampScroll(value) {
        var max = calendarMaxScroll();
        if (!(value > 0)) return 0;
        return value > max ? max : value;
    }
    function calendarCurrentCenterIndex() {
        if (!calendarMonthH || !calendarTotalMonths) return calendarTodayIndex || 0;
        var idx = Math.floor((calendarScrollPos + calendarViewHeight() / 2) / calendarMonthH);
        return Math.max(0, Math.min(calendarTotalMonths - 1, idx));
    }
    function calendarDateRow(year, month0, day) {
        var offset = (new Date(year, month0, 1).getDay() + 6) % 7;
        return Math.floor((offset + day - 1) / 7);
    }
    function calendarTodayTarget(center) {
        var now = new Date();
        var y = now.getFullYear();
        var m = now.getMonth();
        var d = now.getDate();
        var idx = calendarIndexFor(y, m);
        if (idx < 0 || idx >= calendarTotalMonths) {
            idx = Math.max(0, Math.min(calendarTotalMonths - 1, calendarTodayIndex));
        }
        var row = calendarDateRow(y, m, d);
        var cellTop = idx * calendarMonthH + calendarTitleH + calendarWeekH + row * calendarDayH;
        var viewH = calendarViewHeight();
        if (center) return calendarClampScroll(cellTop + calendarDayH / 2 - viewH / 2);
        var top = idx * calendarMonthH;
        var cellBottom = cellTop + calendarDayH;
        if (cellBottom + 6 > top + viewH) top = cellBottom + 6 - viewH;
        return calendarClampScroll(top);
    }
    function calendarRenderWindow(force) {
        if (!calendarTrackEl || !calendarMonthH) return false;
        var pos = calendarScrollPos;
        var viewH = calendarViewHeight();
        var first = Math.floor(pos / calendarMonthH);
        var last = Math.floor((pos + viewH - 1) / calendarMonthH);
        first = Math.max(0, Math.min(calendarTotalMonths - 1, first));
        last = Math.max(first, Math.min(calendarTotalMonths - 1, last));
        var need = force === true || calendarRenderedStart < 0
            || first < calendarRenderedStart || last > calendarRenderedEnd;
        if (!need && calendarRenderedStart > 0 && first === calendarRenderedStart) need = true;
        if (!need && calendarRenderedEnd < calendarTotalMonths - 1 && last === calendarRenderedEnd) need = true;
        if (!need) return false;
        var start = Math.max(0, first - 2);
        var end = Math.min(calendarTotalMonths - 1, last + 2);
        var html = '';
        for (var idx = start; idx <= end; idx += 1) html += calendarMonthBlockHtml(idx);
        calendarTrackEl.innerHTML = html;
        calendarRenderedStart = start;
        calendarRenderedEnd = end;
        calendarRenderedTodayCell = calendarTrackEl.querySelector('.dr-cal-day.is-today') || null;
        return true;
    }
    function calendarUpdateReturnButton() {
        if (!calendarReturnBtn || !calendarViewportEl) return;
        var show = true;
        var cell = calendarRenderedTodayCell;
        if (cell && cell.isConnected) {
            var cr = cell.getBoundingClientRect();
            var vr = calendarViewportEl.getBoundingClientRect();
            if (cr.width > 0 && cr.height > 0) {
                show = !(cr.top >= vr.top - 0.5 && cr.bottom <= vr.bottom + 0.5
                    && cr.left >= vr.left - 0.5 && cr.right <= vr.right + 0.5);
            }
        }
        if (calendarReturnBtn.hidden !== !show) calendarReturnBtn.hidden = !show;
    }
    function calendarSyncHeader() {
        if (!calendarCardEl || !calendarMonthH) return;
        var idx = calendarCurrentCenterIndex();
        var ym = calendarMonthAt(idx);
        if (ym.year !== calendarViewYear || ym.month !== calendarViewMonth) {
            calendarViewYear = ym.year;
            calendarViewMonth = ym.month;
            var ymEl = calendarCardEl.querySelector('[data-dr-cal-ym]');
            if (ymEl) {
                setTextIfChanged(ymEl, calendarViewLabel());
                var aria = '选择年月，当前显示 ' + calendarViewAria();
                if (ymEl.getAttribute('aria-label') !== aria) ymEl.setAttribute('aria-label', aria);
            }
            if (calendarPickerOpen) {
                calendarPickerYear = calendarViewYear;
                calendarPickerMonth = calendarViewMonth;
                calendarSyncPickerMonths();
            }
        }
        var prevBtn = calendarCardEl.querySelector('[data-dr-cal-prev]');
        var nextBtn = calendarCardEl.querySelector('[data-dr-cal-next]');
        if (prevBtn) prevBtn.disabled = idx <= 0;
        if (nextBtn) nextBtn.disabled = idx >= calendarTotalMonths - 1;
    }
    function calendarApplyScroll(pos) {
        if (!calendarViewportEl) return;
        pos = calendarClampScroll(pos);
        calendarScrollPos = pos;
        calendarViewportEl.scrollTop = pos;
        calendarLastWrittenScroll = calendarViewportEl.scrollTop;
        calendarRenderWindow(false);
        calendarSyncHeader();
        calendarUpdateReturnButton();
    }
    function calendarScrollFrame(ts) {
        calendarAnimRaf = 0;
        if (!calendarViewportEl || !calendarMonthH) return;
        if (!calendarAnimLast) calendarAnimLast = ts - 16;
        var dt = Math.min(34, Math.max(6, ts - calendarAnimLast));
        calendarAnimLast = ts;
        var max = calendarMaxScroll();
        if (calendarScrollTarget > max) calendarScrollTarget = max;
        if (calendarScrollTarget < 0) calendarScrollTarget = 0;
        var diff = calendarScrollTarget - calendarScrollPos;
        var factor = 1 - Math.exp(-dt / 90);
        var step = diff * factor;
        var maxStep = Math.max(180, calendarViewHeight() * 1.85) * (dt / 16.67);
        if (step > maxStep) step = maxStep;
        else if (step < -maxStep) step = -maxStep;
        var next = calendarScrollPos + step;
        if (Math.abs(diff) < 0.5) next = calendarScrollTarget;
        calendarApplyScroll(next);
        if (Math.abs(calendarScrollTarget - calendarScrollPos) > 0.35) {
            calendarAnimRaf = window.requestAnimationFrame(calendarScrollFrame);
        } else {
            calendarAnimLast = 0;
            if (calendarScrollPos !== calendarScrollTarget) calendarApplyScroll(calendarScrollTarget);
        }
    }
    function calendarStartAnim() {
        if (calendarAnimRaf) return;
        calendarAnimLast = 0;
        calendarAnimRaf = window.requestAnimationFrame(calendarScrollFrame);
    }
    function calendarScrollTo(target, immediate) {
        if (!calendarViewportEl) return;
        target = calendarClampScroll(target);
        calendarScrollTarget = target;
        if (immediate) {
            if (calendarAnimRaf) {
                window.cancelAnimationFrame(calendarAnimRaf);
                calendarAnimRaf = 0;
                calendarAnimLast = 0;
            }
            calendarApplyScroll(target);
        } else {
            calendarStartAnim();
        }
    }
    function calendarScrollToMonthIndex(index, immediate) {
        index = Math.max(0, Math.min(calendarTotalMonths - 1, index));
        calendarScrollTo(index * calendarMonthH, immediate);
    }
    function calendarScrollToDateKey(key) {
        var parts = String(key || '').split('-');
        if (parts.length !== 3) return;
        var y = Number(parts[0]);
        var m = Number(parts[1]) - 1;
        var d = Number(parts[2]);
        var idx = calendarIndexFor(y, m);
        if (idx < 0 || idx >= calendarTotalMonths || !d) return;
        var row = calendarDateRow(y, m, d);
        var cellTop = idx * calendarMonthH + calendarTitleH + calendarWeekH + row * calendarDayH;
        calendarScrollTo(cellTop + calendarDayH / 2 - calendarViewHeight() / 2, false);
    }
    function onCalendarViewportScroll() {
        if (!calendarViewportEl) return;
        var st = calendarViewportEl.scrollTop;
        if (Math.abs(st - calendarLastWrittenScroll) < 2) return;
        calendarScrollPos = st;
        calendarScrollTarget = st;
        calendarRenderWindow(false);
        calendarSyncHeader();
        calendarUpdateReturnButton();
    }
    function calendarMeasureGeometry() {
        calendarMonthH = 254;
        calendarTitleH = 22;
        calendarWeekH = 16;
        calendarDayH = 36;
        calendarViewH = 232;
        if (!calendarViewportEl || !calendarTrackEl) return;
        var vh = calendarViewportEl.clientHeight;
        if (vh > 0) calendarViewH = vh;
        if (vh > 0) {
            calendarGeometryMeasured = true;
            calendarTrackEl.innerHTML = calendarMonthBlockHtml(0);
            var blk = calendarTrackEl.querySelector('.dr-cal-mblock');
            if (blk) {
                var bh = blk.getBoundingClientRect().height;
                if (bh > 0) calendarMonthH = bh;
                var titleEl = blk.querySelector('.dr-cal-mtitle');
                var weekEl = blk.querySelector('.dr-cal-weekrow');
                var dayEl = blk.querySelector('.dr-cal-day');
                if (titleEl) {
                    var th = titleEl.getBoundingClientRect().height;
                    if (th > 0) calendarTitleH = th;
                }
                if (weekEl) {
                    var wh = weekEl.getBoundingClientRect().height;
                    if (wh > 0) calendarWeekH = wh;
                }
                if (dayEl) {
                    var dh = dayEl.getBoundingClientRect().height;
                    if (dh > 0) calendarDayH = dh;
                }
            }
            calendarTrackEl.innerHTML = '';
        }
    }
    function calendarInitScroll() {
        if (!calendarCardEl) return;
        calendarViewportEl = calendarCardEl.querySelector('[data-dr-cal-viewport]');
        calendarTrackEl = calendarCardEl.querySelector('[data-dr-cal-track]');
        calendarReturnBtn = calendarCardEl.querySelector('[data-dr-cal-return]');
        if (!calendarViewportEl || !calendarTrackEl) return;
        calendarViewportEl.addEventListener('scroll', onCalendarViewportScroll, { passive: true });
        calendarMeasureGeometry();
        calendarRenderedStart = -1;
        calendarRenderedEnd = -1;
        calendarRenderedTodayCell = null;
        calendarTrackEl.style.height = (calendarTotalMonths * calendarMonthH) + 'px';
        var target = calendarTodayTarget(false);
        calendarScrollPos = target;
        calendarScrollTarget = target;
        calendarLastWrittenScroll = -1;
        calendarViewportEl.scrollTop = target;
        calendarLastWrittenScroll = calendarViewportEl.scrollTop;
        calendarRenderWindow(true);
        calendarSyncHeader();
        calendarUpdateReturnButton();
    }
    function calendarOnHomeShown() {
        if (!calendarViewportEl || !calendarTrackEl) return;
        var vh = calendarViewportEl.clientHeight;
        /* 从隐藏状态（display:none）回来时尺寸可能才第一次量准：只有还没量过、
           高度变了或上次没渲染过才重测并重建月份块；几何没变就只恢复滚动位置，
           不再每次回首页都把 calendarTrackEl.innerHTML 整块重画一遍。 */
        var geometryChanged = vh > 0 && (!calendarGeometryMeasured || Math.abs(vh - calendarViewH) > 0.5);
        if (geometryChanged) {
            calendarMeasureGeometry();
            calendarTrackEl.style.height = (calendarTotalMonths * calendarMonthH) + 'px';
            calendarScrollPos = calendarClampScroll(calendarScrollPos);
            calendarScrollTarget = calendarScrollPos;
        }
        var needsRender = geometryChanged || calendarRenderedStart < 0 || calendarRenderedEnd < 0
            || calendarRenderedStart > calendarRenderedEnd;
        calendarLastWrittenScroll = -1;
        calendarViewportEl.scrollTop = calendarScrollPos;
        calendarLastWrittenScroll = calendarViewportEl.scrollTop;
        if (needsRender) {
            calendarRenderedStart = -1;
            calendarRenderedEnd = -1;
            calendarRenderWindow(true);
        } else {
            calendarRenderWindow(false);
        }
        calendarSyncHeader();
        calendarUpdateReturnButton();
    }
    function calendarRefreshToday() {
        calendarRenderedStart = -1;
        calendarRenderedEnd = -1;
        calendarRenderWindow(true);
        calendarSyncHeader();
        calendarUpdateReturnButton();
    }
    function calendarMotionOff() {
        return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }
    function openCalendarPicker() {
        if (!calendarCardEl) return;
        var picker = calendarCardEl.querySelector('[data-dr-cal-picker]');
        var jump = calendarCardEl.querySelector('[data-dr-cal-jump]');
        if (!picker) return;
        window.clearTimeout(calendarPickerCloseTimer);
        calendarPickerCloseTimer = 0;
        picker.onanimationend = null;
        picker.classList.remove('is-closing');
        calendarPickerOpen = true;
        picker.hidden = false;
        if (jump) jump.setAttribute('aria-expanded', 'true');
        syncCalendarPicker();
    }
    function closeCalendarPicker(focusBack) {
        if (!calendarCardEl || !calendarPickerOpen) return;
        var picker = calendarCardEl.querySelector('[data-dr-cal-picker]');
        var jump = calendarCardEl.querySelector('[data-dr-cal-jump]');
        calendarPickerOpen = false;
        if (jump) {
            jump.setAttribute('aria-expanded', 'false');
            if (focusBack) {
                try { jump.focus({ preventScroll: true }); } catch (error) { jump.focus(); }
            }
        }
        if (!picker) return;
        window.clearTimeout(calendarPickerCloseTimer);
        if (calendarMotionOff()) {
            picker.onanimationend = null;
            picker.classList.remove('is-closing');
            picker.hidden = true;
            return;
        }
        picker.onanimationend = function (event) {
            if (event && event.target !== picker) return;
            finish();
        };
        var finish = function () {
            picker.onanimationend = null;
            window.clearTimeout(calendarPickerCloseTimer);
            calendarPickerCloseTimer = 0;
            if (calendarPickerOpen) return;
            picker.hidden = true;
            picker.classList.remove('is-closing');
        };
        picker.classList.add('is-closing');
        /* 兜底：卡片被隐藏 / 标签页在后台时动画事件可能不来 */
        calendarPickerCloseTimer = window.setTimeout(finish, 320);
    }
    function shiftCalendarMonth(delta) {
        if (!calendarViewportEl || !calendarMonthH) return;
        closeCalendarPicker(false);
        var idx = calendarCurrentCenterIndex() + delta;
        if (idx < 0 || idx >= calendarTotalMonths) return;
        calendarScrollToMonthIndex(idx, false);
    }
    function selectCalendarDay(key, scrollToDate) {
        var parts = String(key || '').split('-');
        if (parts.length !== 3) return;
        var y = Number(parts[0]);
        var m = Number(parts[1]) - 1;
        var d = Number(parts[2]);
        if (!y || m < 0 || m > 11 || !d) return;
        var idx = calendarIndexFor(y, m);
        if (idx < 0 || idx >= calendarTotalMonths) return;
        calendarSelectedKey = key;
        calendarRenderedStart = -1;
        calendarRenderedEnd = -1;
        calendarRenderWindow(true);
        calendarSyncHeader();
        calendarUpdateReturnButton();
        if (scrollToDate) calendarScrollToDateKey(key);
    }
    function goCalendarToday() {
        closeCalendarPicker(true);
        calendarSelectedKey = '';
        calendarRenderedStart = -1;
        calendarRenderedEnd = -1;
        calendarRenderWindow(true);
        if (!calendarViewportEl) return;
        calendarScrollTo(calendarTodayTarget(true), false);
    }
    function applyCalendarPickerYear(year) {
        if (year < calendarRangeStartYear || year > calendarEndYear()) return;
        calendarPickerYear = year;
        calendarPickerMonth = calendarClampPickerMonth(year, calendarPickerMonth);
        calendarSyncPickerMonths();
    }
    function calendarTick() {
        if (!calendarCardEl) return;
        if (document.hidden) {
            window.clearTimeout(calendarTimer);
            calendarTimer = window.setTimeout(calendarTick, 1000);
            return;
        }
        syncCalendarCard();
    }
    function syncCalendarCard(force) {
        if (!calendarCardEl) return;
        var now = new Date();
        var hh = pad2(now.getHours());
        var mm = pad2(now.getMinutes());
        var ss = pad2(now.getSeconds());
        var hm = hh + ':' + mm;
        var todayKey = calendarDateKey(now);
        var clockSig = hm + ':' + ss + '|' + todayKey;
        if (force === true || clockSig !== calendarClockSig) {
            calendarClockSig = clockSig;
            setTextIfChanged(calendarCardEl.querySelector('[data-dr-cal-hm]'), hm);
            setTextIfChanged(calendarCardEl.querySelector('[data-dr-cal-sec]'), ':' + ss);
            var timeEl = calendarCardEl.querySelector('[data-dr-cal-time]');
            if (timeEl) {
                var iso = now.getFullYear() + '-' + pad2(now.getMonth() + 1) + '-' + pad2(now.getDate()) + 'T' + hm + ':' + ss;
                if (timeEl.getAttribute('datetime') !== iso) timeEl.setAttribute('datetime', iso);
            }
            setTextIfChanged(calendarCardEl.querySelector('[data-dr-cal-date]'), calendarDateLabel(now));
        }
        if (force === true || todayKey !== calendarTodayKey) {
            var monthKey = now.getFullYear() + '-' + pad2(now.getMonth() + 1);
            if (monthKey !== calendarAnchorMonthKey) {
                /* 跨月：按新的「今天」重建前后 10 年范围，并回到今天 */
                closeCalendarPicker(false);
                calendarInitRange(now);
                calendarSelectedKey = '';
                calendarDayInfoCache = {};
                calendarViewYear = now.getFullYear();
                calendarViewMonth = now.getMonth();
                calendarPickerYear = calendarViewYear;
                calendarPickerMonth = calendarViewMonth;
                if (calendarCardEl) {
                    var yearSelect = calendarCardEl.querySelector('[data-dr-cal-year]');
                    if (yearSelect) yearSelect.innerHTML = calendarYearOptionsHtml(calendarViewYear);
                    calendarSyncPickerMonths();
                }
                if (calendarTrackEl) {
                    calendarRenderedStart = -1;
                    calendarRenderedEnd = -1;
                    calendarRenderedTodayCell = null;
                    calendarTrackEl.style.height = (calendarTotalMonths * calendarMonthH) + 'px';
                    var target = calendarTodayTarget(false);
                    calendarScrollPos = target;
                    calendarScrollTarget = target;
                    calendarLastWrittenScroll = -1;
                    if (calendarViewportEl) {
                        calendarViewportEl.scrollTop = target;
                        calendarLastWrittenScroll = calendarViewportEl.scrollTop;
                    }
                    calendarRenderWindow(true);
                    calendarSyncHeader();
                    calendarUpdateReturnButton();
                }
            } else {
                calendarTodayKey = todayKey;
                calendarRefreshToday();
            }
        }
        window.clearTimeout(calendarTimer);
        calendarTimer = window.setTimeout(calendarTick, Math.max(200, 1000 - now.getMilliseconds() + 15));
    }
    function onCalendarChange(event) {
        if (!calendarCardEl || !event.target || !event.target.closest) return;
        var select = event.target.closest('[data-dr-cal-year]');
        if (!select) return;
        var year = Number(select.value);
        if (year >= calendarRangeStartYear && year <= calendarEndYear()) {
            applyCalendarPickerYear(year);
        } else {
            select.value = String(calendarPickerYear);
        }
    }
    function onCalendarOutsideClick(event) {
        if (!calendarPickerOpen || !calendarCardEl) return;
        if (calendarCardEl.contains(event.target)) return;
        closeCalendarPicker();
    }
    function onCalendarKeydown(event) {
        if (calendarPickerOpen && event.key === 'Escape') {
            event.preventDefault();
            closeCalendarPicker(true);
        }
    }
    /* 鼠标 / 触控板在日期列表上滚动：一次滚轮约移动两行（36px × 2），
       目标值累加后用 rAF 平滑逼近，带轻微惯性；始终夹在 [0, maxScroll]，边界不露空白 */
    function onCalendarWheel(event) {
        if (!calendarCardEl || !calendarViewportEl || event.ctrlKey) return;
        if (!event.target || !event.target.closest || !event.target.closest('[data-dr-cal-stage]')) return;
        if (calendarPickerOpen) closeCalendarPicker(false);
        var dy = event.deltaY;
        if (event.deltaMode === 1) dy *= 33;
        else if (event.deltaMode === 2) dy *= 300;
        if (!dy) return;
        event.preventDefault();
        var rows = calendarDayH || 36;
        var amount = (dy / 100) * rows * 2;
        var max = calendarMaxScroll();
        var next = calendarScrollTarget + amount;
        if (next < 0) next = 0;
        if (next > max) next = max;
        calendarScrollTarget = next;
        calendarStartAnim();
    }
    function onCalendarVisibility() {
        if (!document.hidden && calendarCardEl) syncCalendarCard();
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

    function routeClass(opt) {
        return opt && opt.views ? ' dr-route dr-route-' + (opt.tier || 'pri') : '';
    }

    function routeData(opt) {
        return opt && opt.views ? ' data-dr-views="' + esc(opt.views) + '"' : '';
    }

    function quoteCardHtml(index, routeOpt) {
        var quote = pickQuote();
        currentQuote = quote;
        return ''
            + '<section class="dr-card dr-quote' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" aria-label="今日一句">'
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

    function latestCardHtml(post, index, routeOpt) {
        var isRoute = !!(routeOpt && routeOpt.views);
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
            + '<section class="dr-card dr-latest' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" ' + (isRoute ? 'aria-label="最近更新"' : 'aria-labelledby="drLatestTitle"') + '>'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-article-line" aria-hidden="true"></i>最近更新</span>'
            +   '</div>'
            +   '<a class="dr-latest-link" href="' + esc(href) + '" data-dr-latest-link data-article-id="' + esc(post.id) + '">'
            +       '<h2 class="dr-latest-title"' + (isRoute ? '' : ' id="drLatestTitle"') + '>' + esc(post.title) + '</h2>'
            +       '<div class="dr-latest-meta">' + tagsHtml
            +           '<span class="dr-latest-date">' + esc(date) + '</span>'
            +       '</div>'
            +       '<span class="dr-latest-more">读这一篇 <i class="ri-arrow-right-line" aria-hidden="true"></i></span>'
            +   '</a>'
            + '</section>';
    }

    function statsCardHtml(posts, index, routeOpt) {
        cachedPostsCount = posts.length;
        var tagCount = cachedTagStats.length;
        return ''
            + '<section class="dr-card dr-stats-card' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" aria-label="小站一览">'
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

    function tagsCardHtml(index, routeOpt) {
        if (!cachedTagStats.length) return '';
        var chips = cachedTagStats.map(function (item) {
            var href = baseUrl() + 'tags/' + encodeURIComponent(item.name) + '/';
            return '<a class="dr-tag-chip" href="' + esc(href) + '" aria-label="查看标签 #' + esc(item.name) + ' 的文章">'
                + '<span class="dr-tag-name">#' + esc(item.name) + '</span>'
                + '<span class="dr-tag-count">' + item.count + '</span>'
                + '</a>';
        }).join('');
        return ''
            + '<section class="dr-card dr-tags-card' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" aria-label="标签">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-price-tag-3-line" aria-hidden="true"></i>标签</span>'
            +       '<span class="dr-card-side">' + cachedTagStats.length + ' 个</span>'
            +   '</div>'
            +   '<div class="dr-tags">' + chips + '</div>'
            + '</section>';
    }

    /* ==================== 新增卡片：随机 / 精选置顶 / 站点年轮 / 快捷入口 / 最近足迹 ==================== */
    function publicPostList() {
        return collectPosts().filter(function (post) {
            return post.isPublic !== false && !post.externalPage;
        });
    }

    function postHref(post) {
        return baseUrl() + 'posts/' + encodeURIComponent(post.id) + '/';
    }

    function firstPostTag(post) {
        return Array.isArray(post.tags) && post.tags.length ? String(post.tags[0]) : '';
    }

    function pickRandomPost(excludeId) {
        var list = publicPostList();
        if (!list.length) return null;
        var pool = list.filter(function (post) { return post.id !== excludeId; });
        if (!pool.length) pool = list;
        return pool[Math.floor(Math.random() * pool.length)];
    }

    function randomCardHtml(index, routeOpt) {
        var post = pickRandomPost(null);
        cachedRandom = post;
        if (!post) return '';
        var tag = firstPostTag(post);
        return ''
            + '<section class="dr-card dr-random' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" aria-label="随机一篇">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-lightbulb-line" aria-hidden="true"></i>随机一篇</span>'
            +       '<span class="dr-card-side" data-dr-random-date>' + esc(shortDate(post.updated || post.date)) + '</span>'
            +   '</div>'
            +   '<a class="dr-random-link" href="' + esc(postHref(post)) + '" data-dr-open-article data-article-id="' + esc(post.id) + '">'
            +       '<h2 class="dr-random-title" data-dr-random-title>' + esc(post.title) + '</h2>'
            +       '<span class="dr-random-tag" data-dr-random-tag>' + (tag ? '#' + esc(tag) : '') + '</span>'
            +   '</a>'
            +   '<div class="dr-random-foot">'
            +       '<button class="dr-random-shuffle" type="button" data-dr-random-shuffle>'
            +           '<i class="ri-refresh-line" aria-hidden="true"></i>换一篇'
            +       '</button>'
            +       '<a class="dr-random-all" href="' + esc(baseUrl() + 'index.html?view=blog') + '" data-dr-goto-blog>全部文章<i class="ri-arrow-right-line" aria-hidden="true"></i></a>'
            +   '</div>'
            + '</section>';
    }

    function renderRandomCards(post) {
        if (!post) return;
        cachedRandom = post;
        var href = postHref(post);
        var tag = firstPostTag(post);
        var date = shortDate(post.updated || post.date);
        var cards = document.querySelectorAll('.dr-random');
        for (var i = 0; i < cards.length; i += 1) {
            var card = cards[i];
            var link = card.querySelector('.dr-random-link');
            if (link) {
                link.setAttribute('href', href);
                link.setAttribute('data-article-id', String(post.id));
            }
            var title = card.querySelector('[data-dr-random-title]');
            if (title) title.textContent = post.title;
            var tagEl = card.querySelector('[data-dr-random-tag]');
            if (tagEl) tagEl.textContent = tag ? '#' + tag : '';
            var dateEl = card.querySelector('[data-dr-random-date]');
            if (dateEl) dateEl.textContent = date;
        }
    }

    function pinnedCardHtml(posts, index, routeOpt) {
        var pinned = posts.filter(function (post) {
            return post.pinned === true && post.isPublic !== false && !post.externalPage;
        }).slice(0, 2);
        cachedPinned = pinned;
        if (!pinned.length) return '';
        var rows = pinned.map(function (post) {
            var tag = firstPostTag(post);
            var meta = (tag ? '#' + esc(tag) + ' · ' : '') + esc(shortDate(post.updated || post.date));
            return '<a class="dr-pin-link" href="' + esc(postHref(post)) + '" data-dr-open-article data-article-id="' + esc(post.id) + '">'
                + '<span class="dr-pin-title">' + esc(post.title) + '</span>'
                + '<span class="dr-pin-meta">' + meta + '</span>'
                + '</a>';
        }).join('');
        return ''
            + '<section class="dr-card dr-pinned' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" aria-label="精选置顶">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-pushpin-2-line" aria-hidden="true"></i>精选置顶</span>'
            +       '<span class="dr-card-side">' + pinned.length + ' 篇</span>'
            +   '</div>'
            +   '<div class="dr-pin-list">' + rows + '</div>'
            + '</section>';
    }

    function countPostWords(text) {
        var plain = String(text || '')
            .replace(/<[^>]*>/g, ' ')
            .replace(/https?:\/\/\S+/g, ' ')
            .replace(/[#>*_`~\-\[\]()!|]/g, ' ');
        var cn = (plain.match(/[\u4e00-\u9fff]/g) || []).length;
        var en = (plain.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+/g) || []).length;
        return cn + en;
    }

    function formatWordCount(count) {
        if (!count) return '0';
        if (count >= 10000) return (count / 10000).toFixed(1).replace(/\.0$/, '') + ' 万';
        if (count >= 1000) return (count / 1000).toFixed(1).replace(/\.0$/, '') + ' 千';
        return String(count);
    }

    function buildYearbook(posts) {
        var visible = posts.filter(function (post) {
            return post.isPublic !== false && !post.externalPage;
        });
        var monthCounts = {};
        var words = 0;
        var latestKey = '';
        visible.forEach(function (post) {
            var date = String(post.updated || post.date || '');
            var matched = /^(\d{4})-(\d{2})/.exec(date);
            if (matched) {
                var key = matched[1] + '-' + matched[2];
                monthCounts[key] = (monthCounts[key] || 0) + 1;
                if (key > latestKey) latestKey = key;
            }
            if (post.content) words += countPostWords(post.content);
        });
        if (!latestKey) return null;
        var year = Number(latestKey.slice(0, 4));
        var month = Number(latestKey.slice(5, 7));
        var months = [];
        var maxCount = 1;
        for (var off = 6; off >= 0; off -= 1) {
            var dateObj = new Date(year, month - 1 - off, 1);
            var key = dateObj.getFullYear() + '-' + pad2(dateObj.getMonth() + 1);
            var count = monthCounts[key] || 0;
            if (count > maxCount) maxCount = count;
            months.push({ label: (dateObj.getMonth() + 1) + '月', count: count });
        }
        return {
            months: months,
            maxCount: maxCount,
            total: posts.length,
            words: words,
            year: year,
            latestLabel: month + ' 月',
        };
    }

    function yearbookCardHtml(posts, index, routeOpt) {
        var data = buildYearbook(posts);
        cachedYearbook = data;
        if (!data) return '';
        var bars = data.months.map(function (item, i) {
            var pct = Math.round(item.count / data.maxCount * 100);
            return '<span class="dr-yb-col">'
                + '<span class="dr-yb-bar' + (i === data.months.length - 1 ? ' is-last' : '') + '" style="height:' + pct + '%"></span>'
                + '<span class="dr-yb-mon">' + item.label + '</span>'
                + '</span>';
        }).join('');
        return ''
            + '<section class="dr-card dr-yearbook' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" aria-label="站点年轮">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-calendar-line" aria-hidden="true"></i>站点年轮</span>'
            +       '<span class="dr-card-side">' + data.year + '</span>'
            +   '</div>'
            +   '<div class="dr-yb-bars" aria-hidden="true">' + bars + '</div>'
            +   '<div class="dr-yb-stats">'
            +       '<span><strong>' + data.total + '</strong> 篇</span>'
            +       '<span><strong>' + esc(formatWordCount(data.words)) + '</strong> 字</span>'
            +       '<span><strong>' + esc(data.latestLabel) + '</strong> 更新</span>'
            +   '</div>'
            + '</section>';
    }

    function linksCardHtml(index, routeOpt) {
        var prefix = baseUrl() + 'index.html?view=';
        var items = [
            ['archive', '归档', 'ri-archive-line'],
            ['tags', '标签', 'ri-price-tag-3-line'],
            ['tweaks', '折腾', 'ri-tools-line'],
            ['music', '歌单', 'ri-music-2-line'],
            ['feedback', '反馈', 'ri-feedback-line'],
            ['about', '关于', 'ri-user-3-line'],
        ];
        var links = items.map(function (item) {
            return '<a class="dr-quick-link" href="' + esc(prefix + item[0]) + '">'
                + '<i class="' + item[2] + '" aria-hidden="true"></i><span>' + item[1] + '</span>'
                + '</a>';
        }).join('');
        return ''
            + '<section class="dr-card dr-links' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" aria-label="快捷入口">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-apps-2-line" aria-hidden="true"></i>快捷入口</span>'
            +   '</div>'
            +   '<div class="dr-links-grid">' + links + '</div>'
            + '</section>';
    }

    function readRecentReadIds() {
        try {
            var raw = JSON.parse(localStorage.getItem(RECENT_READ_KEY) || '[]');
            if (!Array.isArray(raw)) return [];
            return raw.map(Number).filter(isFiniteNumber).slice(0, 3);
        } catch (error) {
            return [];
        }
    }

    function writeRecentReadIds(ids) {
        try { localStorage.setItem(RECENT_READ_KEY, JSON.stringify(ids.slice(0, 3))); } catch (error) {}
    }

    function rememberRead(id) {
        id = Number(id);
        if (!isFiniteNumber(id)) return;
        var next = [id].concat(readRecentReadIds().filter(function (item) { return item !== id; })).slice(0, 3);
        writeRecentReadIds(next);
        refreshFootprintCards();
    }

    function readRecentListen() {
        try {
            var raw = JSON.parse(localStorage.getItem(RECENT_LISTEN_KEY) || '[]');
            if (!Array.isArray(raw)) return [];
            return raw.filter(function (item) { return item && item.title; }).slice(0, 3);
        } catch (error) {
            return [];
        }
    }

    function writeRecentListen(items) {
        try { localStorage.setItem(RECENT_LISTEN_KEY, JSON.stringify(items.slice(0, 3))); } catch (error) {}
    }

    function recentReadListHtml() {
        var ids = readRecentReadIds();
        var posts = collectPosts();
        var rows = [];
        ids.forEach(function (id) {
            for (var i = 0; i < posts.length; i += 1) {
                var post = posts[i];
                if (post.id === id && post.isPublic !== false) {
                    rows.push('<a class="dr-foot-item" href="' + esc(postHref(post)) + '" data-dr-open-article data-article-id="' + esc(post.id) + '">'
                        + '<span class="dr-foot-item-title">' + esc(post.title) + '</span>'
                        + '</a>');
                    break;
                }
            }
        });
        if (!rows.length) return '<span class="dr-foot-empty">还没有阅读记录</span>';
        return rows.slice(0, 2).join('');
    }

    function recentListenListHtml() {
        var items = readRecentListen().slice(0, 2).map(function (item) {
            return { title: item.title, artist: item.artist || '' };
        });
        var tracks = Array.isArray(window.ANNIE_MUSIC_TRACKS) ? window.ANNIE_MUSIC_TRACKS : [];
        if (items.length < 2) {
            for (var i = 0; i < tracks.length && items.length < 2; i += 1) {
                var track = tracks[i];
                if (!track || !track.title) continue;
                var exists = items.some(function (item) { return item.title === track.title; });
                if (!exists) items.push({ title: track.title, artist: track.artist || '' });
            }
        }
        if (!items.length) return '<span class="dr-foot-empty">去歌单挑一首</span>';
        var href = baseUrl() + 'index.html?view=music';
        return items.map(function (item) {
            return '<a class="dr-foot-item" href="' + esc(href) + '">'
                + '<span class="dr-foot-item-title">' + esc(item.title) + '</span>'
                + '<span class="dr-foot-item-meta">' + esc(item.artist || '去听') + '</span>'
                + '</a>';
        }).join('');
    }

    function recentListenCardHtml(index, routeOpt) {
        return ''
            + '<section class="dr-card dr-recent-listen' + routeClass(routeOpt) + '"' + routeData(routeOpt) + ' style="--dr-i:' + index + '" aria-label="最近在听">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-music-2-line" aria-hidden="true"></i>最近在听</span>'
            +   '</div>'
            +   '<div class="dr-foot-list" data-dr-foot-listen>' + recentListenListHtml() + '</div>'
            + '</section>';
    }

    function footprintCardHtml(index) {
        return ''
            + '<section class="dr-card dr-footprint" style="--dr-i:' + index + '" aria-label="最近足迹">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-history-line" aria-hidden="true"></i>最近足迹</span>'
            +   '</div>'
            +   '<div class="dr-foot-sec">'
            +       '<span class="dr-foot-label"><i class="ri-article-line" aria-hidden="true"></i>最近在读</span>'
            +       '<div class="dr-foot-list" data-dr-foot-read>' + recentReadListHtml() + '</div>'
            +   '</div>'
            +   '<div class="dr-foot-sec">'
            +       '<span class="dr-foot-label"><i class="ri-music-2-line" aria-hidden="true"></i>最近常听</span>'
            +       '<div class="dr-foot-list" data-dr-foot-listen>' + recentListenListHtml() + '</div>'
            +   '</div>'
            + '</section>';
    }

    function refreshFootprintCards() {
        var readEls = document.querySelectorAll('[data-dr-foot-read]');
        for (var i = 0; i < readEls.length; i += 1) readEls[i].innerHTML = recentReadListHtml();
        var listenEls = document.querySelectorAll('[data-dr-foot-listen]');
        for (var j = 0; j < listenEls.length; j += 1) listenEls[j].innerHTML = recentListenListHtml();
    }

    function captureListenNow() {
        var titleEl = document.getElementById('musicEntryTitle');
        if (!titleEl) return;
        var title = String(titleEl.textContent || '').trim();
        if (!title) return;
        var metaEl = document.getElementById('musicEntryMeta');
        var rawMeta = metaEl ? String(metaEl.textContent || '').trim() : '';
        var artist = rawMeta.split(' · ')[0];
        var tracks = Array.isArray(window.ANNIE_MUSIC_TRACKS) ? window.ANNIE_MUSIC_TRACKS : [];
        for (var i = 0; i < tracks.length; i += 1) {
            if (tracks[i] && tracks[i].title === title) {
                artist = tracks[i].artist || artist;
                break;
            }
        }
        var list = readRecentListen().filter(function (item) {
            return !(item.title === title && (item.artist || '') === artist);
        });
        list.unshift({ title: title, artist: artist });
        writeRecentListen(list.slice(0, 3));
        refreshFootprintCards();
    }

    function initMusicTracking() {
        if (musicWatch) return;
        var titleEl = document.getElementById('musicEntryTitle');
        if (titleEl && typeof MutationObserver === 'function') {
            musicWatch = new MutationObserver(captureListenNow);
            musicWatch.observe(titleEl, { childList: true, subtree: true, characterData: true });
            var metaEl = document.getElementById('musicEntryMeta');
            if (metaEl) musicWatch.observe(metaEl, { childList: true, subtree: true, characterData: true });
        }
        var toggle = document.getElementById('musicEntryToggle');
        if (toggle) toggle.addEventListener('click', function () { window.setTimeout(captureListenNow, 50); });
    }

    function bindReadTracking() {
        if (readTrackerBound) return;
        readTrackerBound = true;
        document.addEventListener('click', function (event) {
            var target = event.target && event.target.closest ? event.target : null;
            if (!target) return;
            if (target.closest('.options, .post-menu')) return;
            var link = target.closest('[data-dr-open-article]');
            if (link) {
                rememberRead(parseInt(link.getAttribute('data-article-id'), 10));
                return;
            }
            var card = target.closest('.post-card[data-article-id]');
            if (card) rememberRead(parseInt(card.getAttribute('data-article-id'), 10));
        }, true);
    }

    /* ==================== 子页上下文卡片（非首页视图） ====================
       桌面两侧栏在非首页视图里换一套卡片：左栏是当前页面的速览 / 提示 + 随机一篇，
       右栏是站点数据与延伸阅读。它们与首页卡片共用同一套 .dr-card / 右键菜单 /
       骨架样式，由 html[data-dr-view] 切换，不发额外请求。
       支持的视图：文章列表 / 归档 / 折腾 / 标签 / 关于 / 歌单 / 文章详情 /
       反馈 / 感谢 / 评论；电影视图整屏播放，不挂侧栏卡片。 */
    function routeTier(views, tier) {
        return { views: views, tier: tier || 'pri' };
    }

    function routeMetricsHtml(items) {
        return '<div class="dr-route-metrics">' + items.map(function (item) {
            return '<div class="dr-route-metric">'
                + '<strong>' + esc(item[0]) + '</strong>'
                + '<span>' + esc(item[1]) + '</span>'
                + '</div>';
        }).join('') + '</div>';
    }

    function searchRouteCardHtml(index, views, tier) {
        return ''
            + '<section class="dr-card dr-route-search' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="找文章">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-search-line" aria-hidden="true"></i>找文章</span>'
            +       '<span class="dr-card-side">Ctrl K</span>'
            +   '</div>'
            +   '<p class="dr-route-desc">按标题、标签或正文关键词搜索全站内容。</p>'
            +   '<button class="dr-route-search-btn" type="button" data-dr-search-open>'
            +       '<i class="ri-search-line" aria-hidden="true"></i><span>搜索全站内容</span>'
            +   '</button>'
            + '</section>';
    }

    function archiveYearStats(posts) {
        /* 口径跟归档页一致：按页面实际列出的文章统计年份（含暂不公开条目） */
        var counts = {};
        var total = 0;
        posts.forEach(function (post) {
            var matched = /^(\d{4})/.exec(String(post.updated || post.date || ''));
            if (!matched) return;
            counts[matched[1]] = (counts[matched[1]] || 0) + 1;
            total += 1;
        });
        var years = Object.keys(counts).sort(function (a, b) { return b.localeCompare(a); });
        return {
            total: total,
            list: years.map(function (year) { return { year: year, count: counts[year] }; }),
        };
    }

    function archiveOverviewCardHtml(index, views, tier) {
        var stats = archiveYearStats(collectPosts());
        if (!stats.list.length) return '';
        var max = 1;
        stats.list.forEach(function (item) { if (item.count > max) max = item.count; });
        var rows = stats.list.map(function (item) {
            var pct = Math.max(8, Math.round(item.count / max * 100));
            return '<li>'
                + '<button type="button" class="dr-route-year" data-dr-archive-year="' + esc(item.year) + '">'
                +   '<span class="dr-route-year-name">' + esc(item.year) + '</span>'
                +   '<span class="dr-route-year-track" aria-hidden="true"><span class="dr-route-year-fill" style="width:' + pct + '%"></span></span>'
                +   '<span class="dr-route-year-count">' + item.count + ' 篇</span>'
                + '</button>'
                + '</li>';
        }).join('');
        return ''
            + '<section class="dr-card dr-route-archive-card' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="归档速览">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-archive-line" aria-hidden="true"></i>归档速览</span>'
            +       '<span class="dr-card-side">' + stats.total + ' 篇</span>'
            +   '</div>'
            +   '<ul class="dr-route-years">' + rows + '</ul>'
            + '</section>';
    }

    function tweaksOverviewCardHtml(index, views, tier) {
        var raw = Array.isArray(window.BLOG_TWEAKS) ? window.BLOG_TWEAKS : [];
        var items = raw.filter(function (item) { return !!(item && item.label); });
        if (!items.length) return '';
        var rows = items.slice(0, 2).map(function (item) {
            var short = String(item.date || '').replace(/^\d{4}\//, '');
            return '<li>'
                + '<button type="button" class="dr-route-ov-item" data-dr-tweak-date="' + esc(item.date || '') + '">'
                +   '<time class="dr-route-ov-date">' + esc(short) + '</time>'
                +   '<span class="dr-route-ov-label">'
                +       (item.emoji ? '<span class="dr-route-ov-emoji" aria-hidden="true">' + esc(item.emoji) + '</span>' : '')
                +       esc(item.label)
                +   '</span>'
                + '</button>'
                + '</li>';
        }).join('');
        return ''
            + '<section class="dr-card dr-route-tweaks-card' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="折腾速览">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-tools-line" aria-hidden="true"></i>折腾速览</span>'
            +       '<span class="dr-card-side">' + items.length + ' 条</span>'
            +   '</div>'
            +   '<p class="dr-route-desc">来不及写成长文的小更新，都堆在这里。</p>'
            +   '<ul class="dr-route-ov-list">' + rows + '</ul>'
            + '</section>';
    }

    function tagRankCardHtml(index, views, tier) {
        var top = cachedTagStats.slice(0, 6);
        if (!top.length) return '';
        var max = top[0].count || 1;
        var rows = top.map(function (item) {
            var pct = Math.max(10, Math.round(item.count / max * 100));
            var href = baseUrl() + 'tags/' + encodeURIComponent(item.name) + '/';
            return '<a class="dr-route-tagrow" href="' + esc(href) + '">'
                + '<span class="dr-route-tag-name">#' + esc(item.name) + '</span>'
                + '<span class="dr-route-tag-track" aria-hidden="true"><span class="dr-route-tag-fill" style="width:' + pct + '%"></span></span>'
                + '<span class="dr-route-tag-n">' + item.count + '</span>'
                + '</a>';
        }).join('');
        return ''
            + '<section class="dr-card dr-route-tag-rank' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="热门标签">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-price-tag-3-line" aria-hidden="true"></i>热门标签</span>'
            +       '<span class="dr-card-side">' + cachedTagStats.length + ' 个</span>'
            +   '</div>'
            +   '<div class="dr-route-tag-list">' + rows + '</div>'
            + '</section>';
    }

    function aboutInfoCardHtml(index, views, tier) {
        var posts = collectPosts();
        var visible = publicPostList();
        var data = cachedYearbook || buildYearbook(posts);
        var latest = latestPost(posts);
        var latestText = latest ? shortDate(latest.updated || latest.date) : '';
        return ''
            + '<section class="dr-card dr-route-about-card' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="小站名片">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-information-line" aria-hidden="true"></i>小站名片</span>'
            +       '<span class="dr-card-side">SITE</span>'
            +   '</div>'
            +   routeMetricsHtml([
                    [String(visible.length), '篇文章'],
                    [formatWordCount(data ? data.words : 0), '总字数（约）'],
                ])
            +   '<p class="dr-route-desc">' + (latestText ? '最近更新 ' + esc(latestText) + ' · ' : '') + '一个人的独立博客，慢慢写，也慢慢改。</p>'
            +   '<div class="dr-route-actions">'
            +       '<a class="dr-route-btn" href="' + esc(baseUrl() + 'feed.xml') + '" target="_blank" rel="noopener" data-confirm-leave="RSS 订阅源" data-confirm-title="打开 RSS 订阅源" data-confirm-desc="地址 https://annie106.github.io/feed.xml 可直接粘进阅读器订阅；继续会打开原始 XML。" title="RSS 订阅：feed.xml"><i class="ri-rss-line" aria-hidden="true"></i>RSS 订阅</a>'
            +       '<a class="dr-route-btn" href="' + esc(baseUrl() + 'index.html?view=tags') + '"><i class="ri-price-tag-3-line" aria-hidden="true"></i>标签总览</a>'
            +   '</div>'
            + '</section>';
    }

    function musicModeText() {
        var mode = '';
        try {
            if (window.AnnieMusicUI && typeof window.AnnieMusicUI.getState === 'function') {
                mode = window.AnnieMusicUI.getState().mode || '';
            }
        } catch (error) {}
        return ({ list: '顺序播放', shuffle: '随机播放', one: '循环播放' })[mode] || '顺序播放';
    }

    function musicNowCardHtml(index, views, tier) {
        var tracks = (Array.isArray(window.ANNIE_MUSIC_TRACKS) ? window.ANNIE_MUSIC_TRACKS : []).filter(function (track) {
            return !!(track && track.title);
        });
        var titleEl = document.getElementById('musicEntryTitle');
        var metaEl = document.getElementById('musicEntryMeta');
        var title = titleEl ? String(titleEl.textContent || '').trim() : '';
        var meta = metaEl ? String(metaEl.textContent || '').trim() : '';
        var mode = musicModeText();
        if (!title && tracks[0]) title = tracks[0].title;
        if (!meta && tracks[0]) meta = tracks[0].artist || '';
        var countText = tracks.length ? tracks.length + ' 首' : '歌单';
        return ''
            + '<section class="dr-card dr-route-music' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="歌单速览">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-music-2-line" aria-hidden="true"></i>歌单速览</span>'
            +       '<span class="dr-card-side" data-dr-music-count>' + esc(countText) + '</span>'
            +   '</div>'
            +   '<div class="dr-route-music-top">'
            +       '<span class="dr-route-music-status"><i class="ri-music-2-line" aria-hidden="true"></i>当前曲目</span>'
            +       '<span class="dr-route-music-mode" data-dr-music-mode>' + esc(mode) + '</span>'
            +   '</div>'
            +   '<strong class="dr-route-music-title" data-dr-music-title>' + esc(title || '还没有曲目') + '</strong>'
            +   '<span class="dr-route-music-meta" data-dr-music-meta>' + esc(meta) + '</span>'
            +   '<button class="dr-route-btn" type="button" data-dr-music-open><i class="ri-play-line" aria-hidden="true"></i>打开播放页</button>'
            + '</section>';
    }

    /* ---------- 电影视图专属卡片：正在播放 / 片单进度 ----------
       状态直接从 movie/player.js 的 AnnieMovie.getState() 读（避免主干懂播放器内部），
       播放进度变化由电影模块派发 annie:movie-state 事件触发 syncMovieCards。
       只在宽屏桌面显示（移动端不挂电影卡片）。 */
    function movieStateSnapshot() {
        if (window.AnnieMovie && typeof window.AnnieMovie.getState === 'function') {
            try {
                var s = window.AnnieMovie.getState();
                if (s) return s;
            } catch (error) {}
        }
        return { title: '', index: -1, total: 0, playing: false, paused: true, currentTime: 0, duration: 0 };
    }

    function fmtMovieClock(seconds) {
        if (!isFinite(seconds) || seconds < 0) seconds = 0;
        seconds = Math.floor(seconds);
        var h = Math.floor(seconds / 3600);
        var m = Math.floor((seconds % 3600) / 60);
        var s = seconds % 60;
        var mm = String(m).padStart(2, '0');
        var ss = String(s).padStart(2, '0');
        return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
    }

    function movieOverviewCardHtml(index, views, tier) {
        var state = movieStateSnapshot();
        var has = !!state.title;
        var title = has ? state.title : '未选择视频';
        var totalText = state.total ? state.total + ' 部' : '片单';
        var status = has ? (state.playing ? '正在播放' : '已暂停') : '待播放';
        var timeText = has
            ? fmtMovieClock(state.currentTime) + ' / ' + (state.duration > 0 ? fmtMovieClock(state.duration) : '--:--')
            : '选一部开始看';
        var pct = state.duration > 0 ? Math.min(100, Math.max(0, state.currentTime / state.duration * 100)) : 0;
        return ''
            + '<section class="dr-card dr-route-movie' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="电影速览">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-film-line" aria-hidden="true"></i>电影速览</span>'
            +       '<span class="dr-card-side" data-dr-movie-count>' + esc(totalText) + '</span>'
            +   '</div>'
            +   '<div class="dr-route-movie-top">'
            +       '<span class="dr-route-movie-status" data-dr-movie-state="' + (has ? (state.playing ? 'playing' : 'paused') : 'idle') + '">'
            +           '<span data-dr-movie-status>' + esc(status) + '</span>'
            +       '</span>'
            +       '<span class="dr-route-movie-time" data-dr-movie-time>' + esc(timeText) + '</span>'
            +   '</div>'
            +   '<strong class="dr-route-movie-title" data-dr-movie-title>' + esc(title) + '</strong>'
            +   '<span class="dr-route-movie-progress" aria-hidden="true"><span data-dr-movie-fill style="width:' + pct.toFixed(2) + '%"></span></span>'
            + '</section>';
    }

    function movieHistoryCardHtml(index, views, tier) {
        return ''
            + '<section class="dr-card dr-route-movie-history' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="观看历史">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-history-line" aria-hidden="true"></i>观看历史</span>'
            +       '<span class="dr-card-side" data-dr-movie-history-count>暂无</span>'
            +   '</div>'
            +   '<div class="dr-route-movie-history-list" data-dr-movie-history-list>'
            +       '<p class="dr-route-movie-history-empty">还没有观看记录，点开一部影片就会记在这里。</p>'
            +   '</div>'
            + '</section>';
    }

    function moviePlaylistCardHtml(index, views, tier) {
        return ''
            + '<section class="dr-card dr-route-movie-playlist' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="片单速览">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-list-check" aria-hidden="true"></i>片单速览</span>'
            +       '<span class="dr-card-side" data-dr-movie-pl-count>片单</span>'
            +   '</div>'
            +   '<div class="dr-route-movie-pl-list" data-dr-movie-pl-list>'
            +       '<p class="dr-route-movie-pl-empty">正在读取片单…</p>'
            +   '</div>'
            + '</section>';
    }

    function articleInfoCardHtml(index, views, tier, label) {
        var title = label || '本文速览';
        return ''
            + '<section class="dr-card dr-route-article' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="' + esc(title) + '">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-file-text-line" aria-hidden="true"></i>' + esc(title) + '</span>'
            +       '<span class="dr-card-side" data-dr-article-date></span>'
            +   '</div>'
            +   '<h2 class="dr-route-article-title" data-dr-article-title>正在读取文章…</h2>'
            +   '<p class="dr-route-article-excerpt" data-dr-article-excerpt hidden></p>'
            +   '<div class="dr-route-metrics">'
            +       '<div class="dr-route-metric"><strong data-dr-article-words>—</strong><span>字数（约）</span></div>'
            +       '<div class="dr-route-metric"><strong data-dr-article-minutes>—</strong><span>分钟读完</span></div>'
            +   '</div>'
            +   '<div class="dr-route-pills" data-dr-article-tags></div>'
            + '</section>';
    }

    function relatedCardHtml(index, views, tier) {
        return ''
            + '<section class="dr-card dr-route-related' + routeClass(routeTier(views, tier)) + '"' + routeData(routeTier(views, tier)) + ' style="--dr-i:' + index + '" aria-label="相关文章">'
            +   '<div class="dr-card-head">'
            +       '<span class="dr-card-label"><i class="ri-link" aria-hidden="true"></i><span data-dr-related-label>相关文章</span></span>'
            +       '<span class="dr-card-side" data-dr-related-count></span>'
            +   '</div>'
            +   '<div class="dr-route-related-list" data-dr-related-list><p class="dr-route-related-empty">正在挑选…</p></div>'
            + '</section>';
    }

    function buildRouteRailHtml(side) {
        var posts = collectPosts();
        var out = [];
        function push(html) { if (html) out.push(html); }
        if (side === 'left') {
            push(searchRouteCardHtml(0, 'blog', 'pri'));
            push(archiveOverviewCardHtml(0, 'archive', 'pri'));
            push(tweaksOverviewCardHtml(0, 'tweaks', 'pri'));
            push(tagRankCardHtml(0, 'tags', 'pri'));
            push(aboutInfoCardHtml(0, 'about', 'pri'));
            push(musicNowCardHtml(0, 'music', 'pri'));
            push(movieOverviewCardHtml(0, 'movie', 'pri'));
            push(movieHistoryCardHtml(1, 'movie', 'pri'));
            push(moviePlaylistCardHtml(2, 'movie', 'sec'));
            push(articleInfoCardHtml(0, 'article', 'pri'));
            push(randomCardHtml(2, routeTier('blog archive tweaks tags about music', 'sec')));
            push(pinnedCardHtml(posts, 1, routeTier('article', 'sec')));
        } else {
            var latest = latestPost(posts);
            if (latest) push(latestCardHtml(latest, 1, routeTier('tweaks movie', 'pri')));
            push(relatedCardHtml(1, 'article', 'pri'));
            push(statsCardHtml(posts, 1, routeTier('about movie', 'pri')));
            push(quoteCardHtml(1, routeTier('tweaks tags music movie', 'pri')));
            push(yearbookCardHtml(posts, 0, routeTier('blog archive tags about music article', 'pri')));
            push(tagsCardHtml(1, routeTier('blog movie', 'sec')));
            push(pinnedCardHtml(posts, 1, routeTier('archive', 'sec')));
            push(linksCardHtml(2, routeTier('blog archive tweaks tags about music article movie', 'ter')));
        }
        return out.join('');
    }

    /* 当前文章视图对应的文章对象：侧栏卡片与正文共用一篇数据 */
    function currentArticlePost() {
        var titleEl = document.getElementById('articleTitle');
        var article = document.getElementById('view-article');
        var title = '';
        if (titleEl && !titleEl.hidden && article && article.classList.contains('active')) {
            title = String(titleEl.textContent || '').trim();
        }
        if (title) {
            var posts = collectPosts();
            for (var i = 0; i < posts.length; i += 1) {
                if (String(posts[i].title || '').trim() === title) return posts[i];
            }
        }
        var matched = /\/posts\/([^/]+)\/?/.exec(location.pathname || '');
        if (matched) {
            var id = matched[1];
            try { id = decodeURIComponent(id); } catch (error) {}
            var all = collectPosts();
            for (var j = 0; j < all.length; j += 1) {
                if (String(all[j].id) === id) return all[j];
            }
        }
        return null;
    }

    /* 只有内容真的变了才写 DOM：移动端子页卡片和视图一起在 #app 里，
       无脑重写 textContent 会被 #app 的 MutationObserver 再次触发，形成死循环。 */
    function setTextIfChanged(node, text) {
        if (!node) return;
        var next = String(text == null ? '' : text);
        if (node.textContent !== next) node.textContent = next;
    }

    function syncArticleInfoCards() {
        var cards = document.querySelectorAll('.dr-route-article');
        if (!cards.length) return;
        var post = currentArticlePost();
        var title = post ? String(post.title || '') : '';
        var dateText = post ? shortDate(post.updated || post.date) : '';
        var words = 0;
        if (post && post.content) words = countPostWords(post.content);
        if (!words) {
            var contentEl = document.getElementById('articleContent');
            if (contentEl) words = countPostWords(contentEl.textContent || '');
        }
        var minutes = words ? Math.max(1, Math.round(words / 300)) : 0;
        var excerpt = post && post.excerpt ? String(post.excerpt).trim() : '';
        var tags = post && Array.isArray(post.tags) ? post.tags.filter(Boolean).slice(0, 4) : [];
        var tagsHtml = tags.map(function (tag) {
            return '<span class="dr-route-pill">#' + esc(tag) + '</span>';
        }).join('');
        var sig = [title, dateText, words, minutes, excerpt, tagsHtml].join('\u0001');
        for (var i = 0; i < cards.length; i += 1) {
            var card = cards[i];
            if (card._drArticleSig === sig) continue;
            card._drArticleSig = sig;
            setTextIfChanged(card.querySelector('[data-dr-article-title]'), title || '文章暂不开放');
            setTextIfChanged(card.querySelector('[data-dr-article-date]'), dateText);
            var excerptNode = card.querySelector('[data-dr-article-excerpt]');
            if (excerptNode) {
                setTextIfChanged(excerptNode, excerpt);
                if (excerptNode.hidden !== !excerpt) excerptNode.hidden = !excerpt;
            }
            var metricsNode = card.querySelector('.dr-route-metrics');
            if (metricsNode && metricsNode.hidden !== !words) metricsNode.hidden = !words;
            setTextIfChanged(card.querySelector('[data-dr-article-words]'), words ? formatWordCount(words) : '');
            setTextIfChanged(card.querySelector('[data-dr-article-minutes]'), minutes ? String(minutes) : '');
            var tagsNode = card.querySelector('[data-dr-article-tags]');
            if (tagsNode) {
                if (tagsNode._drTagsHtml !== tagsHtml) {
                    tagsNode._drTagsHtml = tagsHtml;
                    tagsNode.innerHTML = tagsHtml;
                }
                if (tagsNode.hidden !== !tags.length) tagsNode.hidden = !tags.length;
            }
        }
    }

    function postSortDate(post) {
        return String(post.updated || post.date || '');
    }

    function syncRelatedCards() {
        var cards = document.querySelectorAll('.dr-route-related');
        if (!cards.length) return;
        var current = currentArticlePost();
        var pool = publicPostList().filter(function (post) {
            return !current || String(post.id) !== String(current.id);
        });
        var matches = [];
        if (current && Array.isArray(current.tags) && current.tags.length) {
            var wanted = current.tags.map(function (tag) { return String(tag); });
            matches = pool.map(function (post) {
                var shared = 0;
                var sharedTag = '';
                (post.tags || []).forEach(function (tag) {
                    if (wanted.indexOf(String(tag)) >= 0) {
                        shared += 1;
                        if (!sharedTag) sharedTag = String(tag);
                    }
                });
                return { post: post, shared: shared, sharedTag: sharedTag };
            }).filter(function (item) { return item.shared > 0; })
              .sort(function (a, b) {
                  if (b.shared !== a.shared) return b.shared - a.shared;
                  return postSortDate(b.post).localeCompare(postSortDate(a.post));
              }).slice(0, 3);
        }
        var label = matches.length ? '相关文章' : '继续阅读';
        if (!matches.length) {
            matches = pool.slice().sort(function (a, b) {
                return postSortDate(b).localeCompare(postSortDate(a));
            }).slice(0, 3).map(function (post) {
                return { post: post, shared: 0, sharedTag: '' };
            });
        }
        var rows = matches.length ? matches.map(function (item) {
            var post = item.post;
            var meta = (item.sharedTag ? '#' + item.sharedTag + ' · ' : '') + shortDate(postSortDate(post));
            return '<a class="dr-route-related-link" href="' + esc(postHref(post)) + '" data-dr-open-article data-article-id="' + esc(post.id) + '">'
                + '<span class="dr-route-related-title">' + esc(post.title) + '</span>'
                + '<span class="dr-route-related-meta">' + esc(meta) + '</span>'
                + '</a>';
        }).join('') : '<p class="dr-route-related-empty">还没有可以推荐的文章。</p>';
        var sig = label + '\u0001' + rows;
        for (var i = 0; i < cards.length; i += 1) {
            var card = cards[i];
            if (card._drRelatedSig === sig) continue;
            card._drRelatedSig = sig;
            setTextIfChanged(card.querySelector('[data-dr-related-label]'), label);
            setTextIfChanged(card.querySelector('[data-dr-related-count]'), matches.length ? matches.length + ' 篇' : '');
            var listNode = card.querySelector('[data-dr-related-list]');
            if (listNode) listNode.innerHTML = rows;
        }
    }

    function syncArticleCards() {
        syncArticleInfoCards();
        syncRelatedCards();
    }

    function syncMusicCard() {
        var cards = document.querySelectorAll('.dr-route-music');
        if (!cards.length) return;
        var titleEl = document.getElementById('musicEntryTitle');
        var metaEl = document.getElementById('musicEntryMeta');
        var tracks = (Array.isArray(window.ANNIE_MUSIC_TRACKS) ? window.ANNIE_MUSIC_TRACKS : []).filter(function (track) {
            return !!(track && track.title);
        });
        var first = tracks[0] || null;
        var title = titleEl ? String(titleEl.textContent || '').trim() : '';
        var meta = metaEl ? String(metaEl.textContent || '').trim() : '';
        var mode = musicModeText();
        if (!title && first) title = first.title;
        if (!meta && first) meta = first.artist || '';
        var countText = tracks.length ? tracks.length + ' 首' : '歌单';
        for (var i = 0; i < cards.length; i += 1) {
            var card = cards[i];
            setTextIfChanged(card.querySelector('[data-dr-music-title]'), title || '还没有曲目');
            setTextIfChanged(card.querySelector('[data-dr-music-meta]'), meta);
            setTextIfChanged(card.querySelector('[data-dr-music-mode]'), mode);
            setTextIfChanged(card.querySelector('[data-dr-music-count]'), countText);
        }
    }

    function syncMovieCards() {
        var cards = document.querySelectorAll('.dr-route-movie');
        if (!cards.length) return;
        var state = movieStateSnapshot();
        var has = !!state.title;
        var title = has ? state.title : '未选择视频';
        var status = has ? (state.playing ? '正在播放' : '已暂停') : '待播放';
        var stateKey = has ? (state.playing ? 'playing' : 'paused') : 'idle';
        var timeText = has
            ? fmtMovieClock(state.currentTime) + ' / ' + (state.duration > 0 ? fmtMovieClock(state.duration) : '--:--')
            : '选一部开始看';
        var countText = state.total ? state.total + ' 部' : '片单';
        var pct = state.duration > 0 ? Math.min(100, Math.max(0, state.currentTime / state.duration * 100)) : 0;
        var sig = [title, status, timeText, countText, pct.toFixed(1)].join('\u0001');
        for (var i = 0; i < cards.length; i += 1) {
            var card = cards[i];
            if (card._drMovieSig === sig) continue;
            card._drMovieSig = sig;
            setTextIfChanged(card.querySelector('[data-dr-movie-title]'), title);
            setTextIfChanged(card.querySelector('[data-dr-movie-status]'), status);
            setTextIfChanged(card.querySelector('[data-dr-movie-time]'), timeText);
            setTextIfChanged(card.querySelector('[data-dr-movie-count]'), countText);
            var statusEl = card.querySelector('.dr-route-movie-status');
            if (statusEl) statusEl.setAttribute('data-dr-movie-state', stateKey);
            var fillEl = card.querySelector('[data-dr-movie-fill]');
            if (fillEl) fillEl.style.width = pct.toFixed(2) + '%';
        }
    }

    function syncMovieHistoryCard() {
        var cards = document.querySelectorAll('.dr-route-movie-history');
        if (!cards.length) return;
        var items = [];
        if (window.AnnieMovie && typeof window.AnnieMovie.getHistory === 'function') {
            try { items = window.AnnieMovie.getHistory() || []; } catch (error) { items = []; }
        }
        items = items.slice().sort(function (a, b) {
            return (Number(b && b.updatedAt) || 0) - (Number(a && a.updatedAt) || 0);
        });
        var visible = items.slice(0, 4);
        var countText = items.length ? items.length + ' 部' : '暂无';
        var html;
        if (!visible.length) {
            html = '<p class="dr-route-movie-history-empty">还没有观看记录，点开一部影片就会记在这里。</p>';
        } else {
            html = visible.map(function (item) {
                var name = String(item && item.name || '');
                var dur = Number(item && item.duration) || 0;
                var cur = Number(item && item.currentTime) || 0;
                var pct = dur > 0 ? Math.min(100, Math.max(0, cur / dur * 100)) : 0;
                var meta;
                if (dur > 0 && cur >= dur - 1) meta = '已看完';
                else if (dur > 0) meta = fmtMovieClock(cur) + ' / ' + fmtMovieClock(dur);
                else if (cur > 0) meta = '看到 ' + fmtMovieClock(cur);
                else meta = '刚刚开始';
                return '<button type="button" class="dr-route-movie-history-item"'
                    + ' data-dr-movie-history-name="' + esc(name) + '"'
                    + ' aria-label="继续观看 ' + esc(name) + '">'
                    +   '<span class="dr-route-movie-history-top">'
                    +       '<span class="dr-route-movie-history-title">' + esc(name) + '</span>'
                    +       '<span class="dr-route-movie-history-meta">' + esc(meta) + '</span>'
                    +   '</span>'
                    +   '<span class="dr-route-movie-history-bar" aria-hidden="true"><span style="width:' + pct.toFixed(1) + '%"></span></span>'
                    + '</button>';
            }).join('');
            if (items.length > visible.length) {
                html += '<p class="dr-route-movie-history-more">还有 ' + (items.length - visible.length) + ' 部更早的记录</p>';
            }
        }
        var sig = countText + '\u0001' + html;
        for (var i = 0; i < cards.length; i += 1) {
            var card = cards[i];
            if (card._drMovieHistorySig === sig) continue;
            card._drMovieHistorySig = sig;
            setTextIfChanged(card.querySelector('[data-dr-movie-history-count]'), countText);
            var listNode = card.querySelector('[data-dr-movie-history-list]');
            if (listNode) listNode.innerHTML = html;
        }
    }

    /* 电影视图左栏「片单速览」：列出全部影片 + 一句简介，点一行切到那部；
       当前播放 / 暂停用行高亮和小喇叭区分（和电影速览、观看历史一起凑成电影三卡）。 */
    function syncMoviePlaylistCard() {
        var cards = document.querySelectorAll('.dr-route-movie-playlist');
        if (!cards.length) return;
        var list = [];
        if (window.AnnieMovie && typeof window.AnnieMovie.getPlaylist === 'function') {
            try { list = window.AnnieMovie.getPlaylist() || []; } catch (error) { list = []; }
        }
        if (!list.length) return;
        var state = movieStateSnapshot();
        var sig = [state.index, state.playing ? 1 : 0, list.length].concat(list.map(function (it) {
            return (it && it.name || '') + '\u0002' + (it && it.desc || '');
        })).join('\u0001');
        var rows = '';
        for (var i = 0; i < list.length; i += 1) {
            var it = list[i] || {};
            var name = String(it.name || '');
            var desc = String(it.desc || '') || '暂无简介';
            var active = i === state.index;
            var icon = active && state.playing ? 'ri-volume-up-line' : 'ri-play-line';
            rows += '<button type="button" class="dr-route-movie-pl-item' + (active ? ' active' : '') + '"'
                + ' data-dr-movie-pl-index="' + i + '"'
                + ' data-dr-movie-pl-name="' + esc(name) + '"'
                + (active ? ' aria-current="true"' : '')
                + ' aria-label="播放 ' + esc(name) + '">'
                +   '<span class="dr-route-movie-pl-idx" aria-hidden="true">' + String(i + 1).padStart(2, '0') + '</span>'
                +   '<span class="dr-route-movie-pl-meta">'
                +       '<span class="dr-route-movie-pl-name">' + esc(name) + '</span>'
                +       '<span class="dr-route-movie-pl-desc">' + esc(desc) + '</span>'
                +   '</span>'
                +   '<i class="' + icon + '" aria-hidden="true"></i>'
                + '</button>';
        }
        var countText = '共 ' + list.length + ' 部';
        var fullSig = sig + '\u0001' + rows;
        for (var c = 0; c < cards.length; c += 1) {
            var card = cards[c];
            if (card._drMoviePlSig === fullSig) continue;
            card._drMoviePlSig = fullSig;
            setTextIfChanged(card.querySelector('[data-dr-movie-pl-count]'), countText);
            var listNode = card.querySelector('[data-dr-movie-pl-list]');
            if (listNode) listNode.innerHTML = rows;
        }
    }

    /* ==================== 卡片右键菜单（由 context-menu.js 调用） ==================== */
    function renderQuoteFields(quote) {
        var cards = document.querySelectorAll('.dr-quote');
        if (!cards.length || !quote) return;
        for (var i = 0; i < cards.length; i += 1) {
            var card = cards[i];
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

    /* 站内视图地址（index.html?view=xxx 或 ?view=xxx）统一走 SPA 切换：
       整页跳转会把两侧卡片重新挂载、骨架和入场动画全部重来一遍，返回时又整页重载。
       只认白名单里的视图，其余链接仍交给浏览器。 */
    var SPA_VIEW_NAMES = ['home', 'blog', 'archive', 'tweaks', 'tags', 'music', 'movie', 'about', 'article', 'feedback', 'thanks', 'comments'];
    function openInternalViewLink(href) {
        if (!href) return false;
        var url;
        try { url = new URL(href, window.location.href); } catch (error) { return false; }
        if (url.origin !== window.location.origin) return false;
        var view = url.searchParams.get('view');
        if (view && SPA_VIEW_NAMES.indexOf(view) >= 0 && !url.hash) {
            document.dispatchEvent(new CustomEvent('annie:open-view', { detail: { view: view } }));
            return true;
        }
        /* 标签详情（/tags/<标签>/）：走站内标签视图，别整页刷新后返回又重载首页 */
        try {
            var basePath = new URL(baseUrl()).pathname;
            var prefix = basePath + 'tags/';
            if (url.pathname.indexOf(prefix) === 0 && !url.hash) {
                var matched = /^([^/]+)\/(?:index\.html)?$/.exec(url.pathname.slice(prefix.length));
                if (matched) {
                    var tag = decodeURIComponent(matched[1]);
                    if (tag) {
                        document.dispatchEvent(new CustomEvent('annie:open-tag', { detail: { tag: tag } }));
                        return true;
                    }
                }
            }
        } catch (error) {}
        return false;
    }

    function navigateTo(url) {
        if (!url) return;
        if (openInternalViewLink(url)) return;
        window.location.href = url;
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

        if (card.classList.contains('dr-route-movie')) {
            var movieState = movieStateSnapshot();
            if (movieState.title) {
                add(movieState.playing ? '暂停' : '播放',
                    movieState.playing ? 'ri-pause-line' : 'ri-play-line',
                    function () {
                        if (window.AnnieMovie && typeof window.AnnieMovie.togglePlay === 'function') {
                            window.AnnieMovie.togglePlay();
                        }
                    });
            }
            if (movieState.title) {
                add('复制视频名称', 'ri-file-copy-line', function () {
                    copyCardText(movieState.title, '视频名称已复制');
                });
            }
            return items;
        }
        if (card.classList.contains('dr-route-movie-playlist')) {
            var plRow = target && target.closest ? target.closest('[data-dr-movie-pl-index]') : null;
            if (plRow) {
                var plIdx = parseInt(plRow.getAttribute('data-dr-movie-pl-index'), 10);
                var plName = plRow.getAttribute('data-dr-movie-pl-name') || '';
                add('播放这部', 'ri-play-line', function () {
                    if (isFinite(plIdx) && window.AnnieMovie && typeof window.AnnieMovie.playIndex === 'function') {
                        window.AnnieMovie.playIndex(plIdx);
                    }
                });
                add('复制视频名称', 'ri-file-copy-line', function () {
                    if (plName) copyCardText(plName, '视频名称已复制');
                });
            }
            return items;
        }
        if (card.classList.contains('dr-route-movie-history')) {
            var historyRow = target && target.closest ? target.closest('[data-dr-movie-history-name]') : null;
            if (historyRow) {
                var historyName = historyRow.getAttribute('data-dr-movie-history-name') || '';
                add('播放这部', 'ri-play-line', function () {
                    if (historyName && window.AnnieMovie && typeof window.AnnieMovie.playByName === 'function') {
                        window.AnnieMovie.playByName(historyName);
                    }
                });
                add('复制视频名称', 'ri-file-copy-line', function () {
                    if (historyName) copyCardText(historyName, '视频名称已复制');
                });
            }
            add('清空观看历史', 'ri-close-line', function () {
                if (window.AnnieMovie && typeof window.AnnieMovie.clearHistory === 'function') {
                    window.AnnieMovie.clearHistory();
                }
            });
            return items;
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
        if (card.classList.contains('dr-calendar')) {
            add('复制当前时间', 'ri-file-copy-line', function () {
                copyCardText(calendarFullText(new Date()), '当前时间已复制');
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
        if (card.classList.contains('dr-random')) {
            add('换一篇', 'ri-refresh-line', function () {
                var next = pickRandomPost(cachedRandom && cachedRandom.id);
                if (next) renderRandomCards(next);
            });
            add('打开这篇', 'ri-article-line', function () {
                var link = card.querySelector('.dr-random-link');
                if (link) link.click();
            });
            add('复制文章链接', 'ri-link', function () {
                if (cachedRandom) copyCardText(postHref(cachedRandom), '文章链接已复制');
            });
            return items;
        }
        if (card.classList.contains('dr-pinned')) {
            add('打开归档', 'ri-archive-line', function () {
                navigateTo(baseUrl() + 'index.html?view=archive');
            });
            add('复制精选列表', 'ri-file-copy-line', function () {
                if (!cachedPinned.length) return;
                copyCardText(cachedPinned.map(function (post) { return post.title; }).join('\n'), '精选列表已复制');
            });
            return items;
        }
        if (card.classList.contains('dr-yearbook')) {
            add('打开归档', 'ri-archive-line', function () {
                navigateTo(baseUrl() + 'index.html?view=archive');
            });
            add('复制站点统计', 'ri-file-copy-line', function () {
                if (!cachedYearbook) return;
                copyCardText(cachedYearbook.total + ' 篇文章 · 约 ' + formatWordCount(cachedYearbook.words)
                    + ' 字 · ' + cachedYearbook.latestLabel + '更新', '站点统计已复制');
            });
            return items;
        }
        if (card.classList.contains('dr-footprint')) {
            add('清空最近在读', 'ri-close-line', function () {
                try { localStorage.removeItem(RECENT_READ_KEY); } catch (error) {}
                refreshFootprintCards();
            });
            add('打开歌单', 'ri-music-2-line', function () {
                navigateTo(baseUrl() + 'index.html?view=music');
            });
            return items;
        }
        return null;
    }

    /* ==================== 视图 / 视口同步 ====================
       当前视图决定 html 上的两个类：
         dr-home-visible  首页卡片可见（并保留首页压过播放列表的层级规则）
         dr-rail-visible  桌面两侧栏整体显示（首页与支持的子页都显示）
       以及 data-dr-view="blog|archive|..."，CSS 按它切换各子页的卡片组。 */
    var ROUTE_VIEW_IDS = ['home', 'blog', 'archive', 'tweaks', 'tags', 'about', 'music', 'movie', 'article'];
    var routeViewName = '';
    /* 各视图两侧栏的滚动位置：离开时记下，回来时恢复，避免每次返回都把侧栏拉回顶部 */
    var railScrollMemory = {};
    var routeViewObserver = null;
    var routeContentObserver = null;
    var routeMusicObserver = null;

    /* 卡片入场动画只播一次：animationend 后打上 data-dr-entered，
       CSS 会屏蔽之后的 animation，切视图隐藏再显示不再重播 */
    function bindCardEnteredOnce(card) {
        if (!card) return;
        card.addEventListener('animationend', function (event) {
            if (event.target !== card || event.animationName !== 'dr-card-in') return;
            if (!card.hasAttribute('data-dr-entered')) card.setAttribute('data-dr-entered', '');
        });
    }

    function detectRailView() {
        var article = document.getElementById('view-article');
        if (article && article.classList.contains('active')) return 'article';
        var active = document.querySelector('#app > .view.active-view')
            || document.querySelector('.view.active-view');
        if (!active || !active.id) return '';
        var name = active.id.replace(/^view-/, '');
        return ROUTE_VIEW_IDS.indexOf(name) >= 0 ? name : '';
    }

    function syncHomeVisibility(force) {
        var view = detectRailView();
        if (force !== true && view === routeViewName) {
            if (view === 'article') syncArticleCards();
            else if (view === 'music') syncMusicCard();
            return;
        }
        if (routeViewName && view !== routeViewName) {
            railScrollMemory[routeViewName] = {
                left: leftRail ? leftRail.scrollTop : 0,
                right: rightRail ? rightRail.scrollTop : 0
            };
        }
        routeViewName = view;
        if (calendarPickerOpen) closeCalendarPicker();
        var root = document.documentElement;
        root.classList.toggle('dr-home-visible', view === 'home');
        root.classList.toggle('dr-rail-visible', !!view);
        if (view) root.setAttribute('data-dr-view', view);
        else root.removeAttribute('data-dr-view');
        if (view === 'home') calendarOnHomeShown();
        /* 两侧栏按视图恢复各自的滚动位置（首次进入为顶部），不再每次切视图都归零 */
        var savedRailScroll = view ? railScrollMemory[view] : null;
        if (leftRail) leftRail.scrollTop = savedRailScroll ? savedRailScroll.left : 0;
        if (rightRail) rightRail.scrollTop = savedRailScroll ? savedRailScroll.right : 0;
        if (view === 'article') syncArticleCards();
        if (view === 'music') syncMusicCard();
        if (view === 'movie') {
            syncMovieCards();
            syncMovieHistoryCard();
        }
        /* 同步量一次（读尺寸会强制按新视图排版），下一帧再兜底一次 */
        updateRailScrollHints();
        scheduleRailScrollHints();
    }

    function watchHomeVisibility() {
        syncHomeVisibility(true);
        if (typeof MutationObserver !== 'function') return;
        var app = document.getElementById('app') || document.body;
        routeViewObserver = new MutationObserver(function () { syncHomeVisibility(false); });
        routeViewObserver.observe(app, { attributes: true, attributeFilter: ['class'], subtree: true, childList: true });

        routeContentObserver = new MutationObserver(function () { syncArticleCards(); });
        [document.getElementById('articleTitle'), document.getElementById('articleContent')]
            .forEach(function (el) {
                if (el) routeContentObserver.observe(el, { childList: true, subtree: true, characterData: true });
            });

        routeMusicObserver = new MutationObserver(function () { syncMusicCard(); });
        ['musicEntryTitle', 'musicEntryMeta'].forEach(function (id) {
            var el = document.getElementById(id);
            if (el) routeMusicObserver.observe(el, { childList: true, subtree: true, characterData: true });
        });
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
            scheduleRailScrollHints();
        });
    }

    /* 侧栏滚动提示：内容超过 max-height 时侧栏可滚，顶部 / 底部渐隐提示还有卡片；
       滚轮 / 触控板 / 键盘滚动都会实时更新这两个类。 */
    function updateRailScrollState(rail) {
        if (!rail) return;
        var canUp = rail.scrollTop > 2;
        /* 卡片入场动画会从 translateY(8px) 滑入，动画期间 scrollHeight 会虚高几像素；
           余量留到 12px，免得内容刚好放得下时误挂底部渐隐 */
        var canDown = rail.scrollHeight - rail.clientHeight - rail.scrollTop > 12;
        if (rail.classList.contains('can-scroll-up') !== canUp) rail.classList.toggle('can-scroll-up', canUp);
        if (rail.classList.contains('can-scroll-down') !== canDown) rail.classList.toggle('can-scroll-down', canDown);
    }

    function updateRailScrollHints() {
        updateRailScrollState(leftRail);
        updateRailScrollState(rightRail);
    }

    function scheduleRailScrollHints() {
        if (railHintRaf) return;
        railHintRaf = window.requestAnimationFrame(function () {
            railHintRaf = 0;
            updateRailScrollHints();
        });
    }

    /* 侧栏滚轮手势判定：滚轮只认卡片热区；在卡片上启动后连续滚动期间（<220ms 间隔）
       整栏短暂接管，卡片滑走露出留白 / 间隙也不把滚轮漏给主页面；停手后热区缩回卡片。 */
    var RAIL_WHEEL_IDLE_MS = 220;

    function railWheelDelta(event, rail) {
        var dy = event.deltaY;
        if (event.deltaMode === 1) dy *= 33;
        else if (event.deltaMode === 2) dy *= rail.clientHeight || 300;
        return dy;
    }

    function railWheelBehavior() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? 'auto'
            : 'smooth';
    }

    function railWheelActive(rail) {
        return rail.classList.contains('is-rail-wheel')
            && Date.now() - (rail._drWheelAt || 0) <= RAIL_WHEEL_IDLE_MS;
    }

    function noteRailWheel(rail) {
        rail._drWheelAt = Date.now();
        rail.classList.add('is-rail-wheel');
        if (rail._drWheelTimer) window.clearTimeout(rail._drWheelTimer);
        rail._drWheelTimer = window.setTimeout(function () {
            rail._drWheelTimer = 0;
            if (Date.now() - (rail._drWheelAt || 0) < RAIL_WHEEL_IDLE_MS) return;
            rail.classList.remove('is-rail-wheel');
        }, RAIL_WHEEL_IDLE_MS + 20);
    }

    function nestedScrollableCanMove(target, root, dy) {
        var el = target && target.nodeType === 1 ? target : null;
        while (el && el !== root) {
            var style = window.getComputedStyle(el);
            if (/(auto|scroll)/.test(style.overflowY) && el.scrollHeight - el.clientHeight > 1) {
                var atTop = el.scrollTop <= 0;
                var atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
                if ((dy < 0 && !atTop) || (dy > 0 && !atBottom)) return true;
            }
            el = el.parentElement;
        }
        return false;
    }

    /* 桌面侧栏滚轮：只滚卡片，不带动主页面。
       1. 热区只认真正的卡片（空闲时栏内留白 / 卡片间隙 pointer-events:none，直接滚主页面）；
          左右侧栏卡片等宽、同样居中，靠中间留白一侧的热区边界对称；
       2. 卡片上滚动：还有余量就放行原生滚动（保留系统平滑滚动 / 触控板惯性），同时加
          is-rail-wheel（CSS overscroll-behavior:contain + pointer-events:auto），连续手势
          期间卡片滑走露出的留白仍由侧栏接管；本事件余量不够跨到边界时阻止默认并平滑补到边界；
       3. 到顶 / 到底 / 卡片栏本身不可滚：一律 preventDefault 吞掉，不改滚主页面；
          停手 220ms 后撤掉 is-rail-wheel，热区缩回卡片，留白重新交给主页面。
       内层可滚区（天气位置搜索结果等）仍优先自己滚；日历日期区由 onCalendarWheel 先
       preventDefault，这里直接跳过。 */
    function onRailWheel(event) {
        if (event.defaultPrevented || event.ctrlKey) return;
        var rail = event.currentTarget;
        var target = event.target;
        var card = target && target.closest ? target.closest('.dr-card') : null;
        var active = railWheelActive(rail);
        if (!active && (!card || !rail.contains(card))) return;
        var dy = railWheelDelta(event, rail);
        if (!dy) return;
        if (nestedScrollableCanMove(target, rail, dy)) return;
        var max = rail.scrollHeight - rail.clientHeight;
        if (max > 1) {
            var remaining = dy > 0 ? max - rail.scrollTop : rail.scrollTop;
            if (remaining > Math.abs(dy) + 1) {
                noteRailWheel(rail);
                return;
            }
            if (remaining > 1) {
                event.preventDefault();
                noteRailWheel(rail);
                var boundary = dy > 0 ? max : 0;
                if (typeof rail.scrollTo === 'function') {
                    try { rail.scrollTo({ top: boundary, behavior: railWheelBehavior() }); }
                    catch (error) { rail.scrollTop = boundary; }
                } else {
                    rail.scrollTop = boundary;
                }
                return;
            }
        }
        event.preventDefault();
        noteRailWheel(rail);
    }

    function bindRailScrollState(rail) {
        if (!rail) return;
        rail.addEventListener('wheel', onRailWheel, { passive: false });
        rail.addEventListener('scroll', function () { updateRailScrollState(rail); }, { passive: true });
        if (typeof MutationObserver === 'function') {
            var contentObserver = new MutationObserver(scheduleRailScrollHints);
            contentObserver.observe(rail, { childList: true, characterData: true, subtree: true });
        }
        if (typeof ResizeObserver === 'function') {
            var sizeObserver = new ResizeObserver(scheduleRailScrollHints);
            sizeObserver.observe(rail);
        }
    }

    /* ==================== 挂载 ==================== */
    function smoothScrollTo(el) {
        if (!el) return;
        var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        var top = el.getBoundingClientRect().top + window.scrollY - 92;
        try { window.scrollTo({ top: Math.max(0, top), behavior: reduce ? 'auto' : 'smooth' }); }
        catch (error) { window.scrollTo(0, Math.max(0, top)); }
    }

    function onCardActionClick(event) {
        var target = event.target;
        if (!target || !target.closest) return;
        if (target.closest('[data-dr-cal-prev]')) {
            event.preventDefault();
            shiftCalendarMonth(-1);
            return;
        }
        if (target.closest('[data-dr-cal-next]')) {
            event.preventDefault();
            shiftCalendarMonth(1);
            return;
        }
        if (target.closest('[data-dr-cal-jump]')) {
            event.preventDefault();
            if (calendarPickerOpen) closeCalendarPicker(false);
            else openCalendarPicker();
            return;
        }
        var calYearStep = target.closest('[data-dr-cal-year-prev], [data-dr-cal-year-next]');
        if (calYearStep) {
            event.preventDefault();
            var nextYear = calendarPickerYear + (calYearStep.hasAttribute('data-dr-cal-year-next') ? 1 : -1);
            if (nextYear >= calendarRangeStartYear && nextYear <= calendarEndYear()) {
                applyCalendarPickerYear(nextYear);
            }
            return;
        }
        var calPickMonth = target.closest('[data-dr-cal-month-pick]');
        if (calPickMonth) {
            event.preventDefault();
            var yearSelect = calendarCardEl ? calendarCardEl.querySelector('[data-dr-cal-year]') : null;
            var pickYear = yearSelect ? Number(yearSelect.value) : calendarPickerYear;
            var pickMonth = Number(calPickMonth.getAttribute('data-dr-cal-month-pick')) - 1;
            var idx = calendarIndexFor(pickYear, pickMonth);
            if (idx >= 0 && idx < calendarTotalMonths) {
                closeCalendarPicker(true);
                calendarScrollToMonthIndex(idx, false);
            }
            return;
        }
        if (target.closest('[data-dr-cal-today], [data-dr-cal-return]')) {
            event.preventDefault();
            goCalendarToday();
            return;
        }
        var calDay = target.closest('[data-dr-cal-day]');
        if (calDay) {
            event.preventDefault();
            selectCalendarDay(calDay.getAttribute('data-dr-cal-day'), calDay.classList.contains('is-other'));
            return;
        }
        var shuffle = target.closest('[data-dr-random-shuffle]');
        if (shuffle) {
            event.preventDefault();
            var next = pickRandomPost(cachedRandom && cachedRandom.id);
            if (next) renderRandomCards(next);
            return;
        }
        if (target.closest('[data-dr-goto-blog]')) {
            event.preventDefault();
            var blogNav = document.querySelector('.nav-links a[data-nav="blog"]');
            if (blogNav) blogNav.click();
            return;
        }
        if (target.closest('[data-dr-search-open]')) {
            event.preventDefault();
            var triggers = document.querySelectorAll('[data-search-open]');
            for (var si = 0; si < triggers.length; si += 1) {
                if (triggers[si].offsetParent !== null) { triggers[si].click(); return; }
            }
            if (triggers[0]) triggers[0].click();
            return;
        }
        var yearBtn = target.closest('[data-dr-archive-year]');
        if (yearBtn) {
            event.preventDefault();
            var year = yearBtn.getAttribute('data-dr-archive-year');
            var years = document.querySelectorAll('#archiveFeed .archive-year-label');
            for (var yi = 0; yi < years.length; yi += 1) {
                if (String(years[yi].textContent || '').trim() === String(year)) {
                    smoothScrollTo(years[yi].closest('.archive-year') || years[yi]);
                    return;
                }
            }
            return;
        }
        var tweakBtn = target.closest('[data-dr-tweak-date]');
        if (tweakBtn) {
            event.preventDefault();
            var date = tweakBtn.getAttribute('data-dr-tweak-date');
            var entries = document.querySelectorAll('#tweaksFeed .tweak-entry');
            for (var ti = 0; ti < entries.length; ti += 1) {
                var timeEl = entries[ti].querySelector('.tweak-date');
                if (timeEl && String(timeEl.textContent || '').trim() === String(date)) {
                    smoothScrollTo(entries[ti]);
                    return;
                }
            }
            return;
        }
        if (target.closest('[data-dr-music-open]')) {
            event.preventDefault();
            if (window.AnnieMusicUI && typeof window.AnnieMusicUI.openPlayer === 'function') {
                window.AnnieMusicUI.openPlayer();
            }
            return;
        }
        var playlistRow = target.closest('[data-dr-movie-pl-index]');
        if (playlistRow) {
            event.preventDefault();
            var plIndex = parseInt(playlistRow.getAttribute('data-dr-movie-pl-index'), 10);
            if (isFinite(plIndex) && window.AnnieMovie && typeof window.AnnieMovie.playIndex === 'function') {
                window.AnnieMovie.playIndex(plIndex);
            }
            return;
        }
        var historyPlay = target.closest('[data-dr-movie-history-name]');
        if (historyPlay) {
            event.preventDefault();
            var historyName = historyPlay.getAttribute('data-dr-movie-history-name') || '';
            if (historyName && window.AnnieMovie && typeof window.AnnieMovie.playByName === 'function') {
                window.AnnieMovie.playByName(historyName);
            }
            return;
        }
        var link = target.closest('[data-dr-open-article], [data-dr-latest-link]');
        if (link) {
            if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            if (typeof event.button === 'number' && event.button !== 0) return;
            var id = parseInt(link.getAttribute('data-article-id'), 10);
            if (!isFinite(id)) return;
            /* 站内无刷新打开：首页卡片或文章列表里已经有一张绑定好 openArticle 的
               .post-card，借它的 click 走同一条 SPA 路径；万一列表里暂时没有
               这张卡，就放行真链接，整页打开静态文章页。 */
            var cards = document.querySelectorAll('.post-card[data-article-id]');
            for (var i = 0; i < cards.length; i += 1) {
                if (parseInt(cards[i].getAttribute('data-article-id'), 10) === id) {
                    event.preventDefault();
                    cards[i].click();
                    return;
                }
            }
            return;
        }
        /* 其余站内视图链接（快捷入口、最近常听、标签总览等）也走 SPA：
           之前是原生锚点，整页刷新后返回首页又要把卡片重新加载一遍。 */
        var navLink = target.closest('a[href]');
        if (!navLink) return;
        if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        if (typeof event.button === 'number' && event.button !== 0) return;
        if (navLink.target && navLink.target !== '_self') return;
        if (navLink.hasAttribute('download') || navLink.hasAttribute('data-confirm-leave')) return;
        if (openInternalViewLink(navLink.href)) event.preventDefault();
    }

    function watchWeatherVisibility() {
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) return;
            if (!weatherCard.classList.contains('mobile-weather')) syncClock();
            if (weatherLoading) return;
            if (!weatherData || Date.now() - weatherFetchedAt >= WEATHER_REFRESH) loadWeather(true);
        });
    }

    function clearSkeletonPlaceholders() {
        var nodes = document.querySelectorAll('.dr-skel-rail, .weather-placeholder, .mobile-welcome-placeholder, .mobile-extra-placeholder, .m-route-skel');
        for (var i = 0; i < nodes.length; i++) {
            if (nodes[i].parentNode) nodes[i].parentNode.removeChild(nodes[i]);
        }
    }

    /* ==================== 移动端补充卡片（≤720px，文档流） ====================
       首页在标签云之后依次放「站点年轮 / 最近足迹 / 快捷入口 / 随机一篇」；
       其余视图不再照搬桌面侧栏的整组卡片：手机端正文已经展示页面主体信息，
       每页只留 2–3 张不重复正文、彼此也不同类的补充卡片，在视图末尾追加
       .m-route-cards 容器。复用桌面卡片的 HTML 与数据逻辑，只加 .m-card
       换一套紧凑样式；置顶文章本来就在列表最前面，不再重复占位置。
       顺序必须与 js/page-scroll-guard.js 的 MOBILE_SKELETON_VIEWS 一致。 */
    /* 通知 script.js 的滚动渐显把新插入的移动端卡片登记进 .is-reveal-hidden / IO */
    function requestScrollRevealRefresh(root) {
        try {
            document.dispatchEvent(new CustomEvent('annie:scroll-reveal-refresh', {
                detail: { root: root || document },
            }));
        } catch (error) {}
    }

    function mobileCardFromHtml(html) {
        var holder = document.createElement('div');
        holder.innerHTML = String(html || '');
        var card = holder.firstElementChild;
        if (!card) return null;
        card.classList.add('m-card');
        return card;
    }

    function renderMobileCards(home) {
        if (!home || home.querySelector('.m-card')) return;
        var posts = collectPosts();
        cachedTagStats = tagStatsOf(posts);
        var group = document.createElement('div');
        group.className = 'm-extra-bottom';
        var yearbookCard = mobileCardFromHtml(yearbookCardHtml(posts, 0));
        if (yearbookCard) group.appendChild(yearbookCard);
        var footprintCard = mobileCardFromHtml(footprintCardHtml(1));
        if (footprintCard) group.appendChild(footprintCard);
        var linksCard = mobileCardFromHtml(linksCardHtml(2));
        if (linksCard) group.appendChild(linksCard);
        var randomCard = mobileCardFromHtml(randomCardHtml(3));
        if (randomCard) group.appendChild(randomCard);
        if (group.children.length) home.appendChild(group);
    }

    var MOBILE_ROUTE_VIEWS = ['blog', 'archive', 'tweaks', 'tags', 'about', 'music', 'article'];

    /* 每页 2–3 张，且彼此不同类、不重复页面主体已有内容；随机一篇只留给首页：
       - blog：正文已有搜索 / 标签筛选 / 文章列表 → 留「站点年轮 + 标签」；
       - archive：正文就是按年归档 → 留「归档速览 + 热门标签 + 今日一句」；
       - tweaks：正文即完整折腾列表 → 留「最近更新 + 折腾速览」；
       - tags：正文即全部标签与篇数 → 留「最近更新 + 热门标签」；
       - about：留「小站一览 + 小站名片」；
       - music：正文已有歌单与播放条 → 留「最近在听 + 今日一句」；
       - article：留「站点年轮 + 文章详情」。 */
    var MOBILE_ROUTE_CARD_SPECS = {
        blog: ['yearbook', 'tags'],
        archive: ['archive', 'tagRank', 'quote'],
        tweaks: ['latest', 'tweaks'],
        tags: ['latest', 'tagRank'],
        about: ['stats', 'aboutInfo'],
        music: ['recentListen', 'quote'],
        article: ['yearbook', 'articleInfo'],
    };
    var MOBILE_ROUTE_CARD_LIMIT = 3;
    var MOBILE_ROUTE_CARD_BUILDERS = {
        yearbook: function (posts, index, view) {
            return yearbookCardHtml(posts, index, routeTier(view, 'pri'));
        },
        tags: function (posts, index, view) {
            return tagsCardHtml(index, routeTier(view, 'sec'));
        },
        archive: function (posts, index, view) {
            return archiveOverviewCardHtml(index, view, 'pri');
        },
        tagRank: function (posts, index, view) {
            return tagRankCardHtml(index, view, 'pri');
        },
        quote: function (posts, index, view) {
            return quoteCardHtml(index, routeTier(view, 'pri'));
        },
        latest: function (posts, index, view) {
            var latest = latestPost(posts);
            return latest ? latestCardHtml(latest, index, routeTier(view, 'pri')) : '';
        },
        tweaks: function (posts, index, view) {
            return tweaksOverviewCardHtml(index, view, 'pri');
        },
        stats: function (posts, index, view) {
            return statsCardHtml(posts, index, routeTier(view, 'pri'));
        },
        aboutInfo: function (posts, index, view) {
            return aboutInfoCardHtml(index, view, 'pri');
        },
        recentListen: function (posts, index, view) {
            return recentListenCardHtml(index, routeTier(view, 'pri'));
        },
        articleInfo: function (posts, index, view) {
            return articleInfoCardHtml(index, view, 'pri', '文章详情');
        },
    };

    function mobileRouteCardsHtml(view) {
        var posts = collectPosts();
        cachedTagStats = tagStatsOf(posts);
        var specs = MOBILE_ROUTE_CARD_SPECS[view] || [];
        var parts = [];
        for (var i = 0; i < specs.length && parts.length < MOBILE_ROUTE_CARD_LIMIT; i += 1) {
            var build = MOBILE_ROUTE_CARD_BUILDERS[specs[i]];
            var html = build ? build(posts, parts.length, view) : '';
            if (html) parts.push(html);
        }
        return parts.join('');
    }

    function ensureMobileRouteCards(view, quiet) {
        var host = document.getElementById('view-' + view);
        if (!host) return null;
        for (var i = 0; i < host.children.length; i += 1) {
            if (host.children[i].classList && host.children[i].classList.contains('m-route-cards')) {
                return host.children[i];
            }
        }
        for (var i = host.children.length - 1; i >= 0; i -= 1) {
            if (host.children[i].classList && host.children[i].classList.contains('m-route-skel')) {
                host.removeChild(host.children[i]);
            }
        }
        var html = mobileRouteCardsHtml(view);
        if (!html) return null;
        var wrap = document.createElement('div');
        wrap.className = 'm-route-cards';
        wrap.setAttribute('data-m-route-view', view);
        wrap.innerHTML = html;
        for (var j = 0; j < wrap.children.length; j += 1) wrap.children[j].classList.add('m-card');
        wrap.addEventListener('click', onCardActionClick);
        host.appendChild(wrap);
        if (!quiet) requestScrollRevealRefresh(document);
        return wrap;
    }

    function renderMobileRouteCards(quiet) {
        for (var i = 0; i < MOBILE_ROUTE_VIEWS.length; i += 1) ensureMobileRouteCards(MOBILE_ROUTE_VIEWS[i], quiet);
    }

    /* 各支持视图在首屏就都在 DOM 里，挂载时一次补齐；反馈 / 感谢 / 评论页不显示卡片 */
    function watchMobileRouteCards() {
        renderMobileRouteCards(true);
    }

    function mount() {
        if (mounted) return;
        var home = document.getElementById('view-home');
        var mobile = !!(window.matchMedia && window.matchMedia('(max-width: 720px)').matches);
        if (!home || document.querySelector(mobile ? '.mobile-weather' : '.desktop-aside')) return;
        mounted = true;

        if (mobile) {
            /* 手机只插正常文档流里的天气摘要卡和欢迎卡：英雄区之后、最新文章之前
               （天气在上、欢迎卡在下，顺序与桌面左栏一致）。不创建桌面左右栏，
               也不改 #app / 音乐模块 / 文章列表的结构。
               建完立刻把首屏的静态骨架摘掉（同一帧完成，不会闪空白）。 */
            var header = home.querySelector('.section-header');
            var holder = document.createElement('div');
            holder.innerHTML = weatherCardHtml(0, true);
            weatherCard = holder.firstElementChild;
            home.insertBefore(weatherCard, header);
            var welcomeHolder = document.createElement('div');
            welcomeHolder.innerHTML = welcomeCardHtml(1, true);
            var mobileWelcome = welcomeHolder.firstElementChild;
            home.insertBefore(mobileWelcome, header);
            welcomeDateEl = mobileWelcome.querySelector('[data-dr-date]');
            welcomeGreetingEl = mobileWelcome.querySelector('[data-dr-greeting]');
            /* 精简卡片：首页标签云后依次放年轮 / 足迹 / 快捷入口 / 随机一篇；
               其它视图只放 2–3 张不重复正文的补充卡片 */
            home.addEventListener('click', onCardActionClick);
            bindReadTracking();
            initMusicTracking();
            renderMobileCards(home);
            clearSkeletonPlaceholders();
            weatherBody = weatherCard.querySelector('[data-dr-weather-body]');
            weatherStatusEl = weatherCard.querySelector('[data-dr-weather-status]');
            weatherRefreshBtn = weatherCard.querySelector('.dr-refresh');
            bindCardEnteredOnce(weatherCard);
            bindCardEnteredOnce(mobileWelcome);
            watchMobileRouteCards();
            watchHomeVisibility();
            /* 卡片已全部插入（首页底部四张 + 各视图 2–3 张补充卡片）：补登记滚动渐显 */
            requestScrollRevealRefresh(document);
            initWeather();
            syncClock();
            watchWeatherVisibility();
            return;
        }

        syncViewportWidth();
        window.addEventListener('resize', onViewportResize, { passive: true });

        /* 左栏：天气 + 欢迎 + 随机一篇 + 最近足迹 + 最近折腾（超出视口时侧栏内滚动；
           足迹放在折腾前，常见 1920×1080 / 1600×900 下「最近常听」不用滚侧栏也能看到） */
        leftRail = document.createElement('aside');
        leftRail.className = 'desktop-aside desktop-aside--left';
        leftRail.setAttribute('aria-label', '天气、欢迎、随机文章与最近足迹');
        leftRail.innerHTML = weatherCardHtml(0) + welcomeCardHtml(1) + randomCardHtml(2)
            + footprintCardHtml(3) + tweaksCardHtml(4);

        weatherCard = leftRail.querySelector('.dr-weather');
        weatherBody = leftRail.querySelector('[data-dr-weather-body]');
        weatherStatusEl = leftRail.querySelector('[data-dr-weather-status]');
        weatherRefreshBtn = leftRail.querySelector('.dr-refresh');
        welcomeDateEl = leftRail.querySelector('[data-dr-date]');
        welcomeGreetingEl = leftRail.querySelector('[data-dr-greeting]');

        /* 右栏：日历与时间 + 最近更新 + 精选置顶 + 今日一句 + 小站一览 + 站点年轮 + 标签 + 快捷入口 */
        var posts = collectPosts();
        cachedTagStats = tagStatsOf(posts);
        var latest = latestPost(posts);
        var cards = [];
        var cardIndex = 0;
        cards.push(calendarCardHtml(cardIndex++));
        if (latest) cards.push(latestCardHtml(latest, cardIndex++));
        var pinnedHtml = pinnedCardHtml(posts, cardIndex++);
        if (pinnedHtml) cards.push(pinnedHtml);
        cards.push(quoteCardHtml(cardIndex++));
        cards.push(statsCardHtml(posts, cardIndex++));
        var yearbookHtml = yearbookCardHtml(posts, cardIndex++);
        if (yearbookHtml) cards.push(yearbookHtml);
        var tagsHtml = tagsCardHtml(cardIndex++);
        if (tagsHtml) cards.push(tagsHtml);
        cards.push(linksCardHtml(cardIndex++));

        rightRail = document.createElement('aside');
        rightRail.className = 'desktop-aside desktop-aside--right';
        rightRail.setAttribute('aria-label', '日历、博客动态与快捷入口');
        rightRail.innerHTML = cards.join('');
        calendarCardEl = rightRail.querySelector('.dr-calendar');

        /* 首页卡片标记为 dr-home-only：非首页视图（dr-home-visible 不在）时隐藏，
           换由下方按当前视图显示的子页卡片；两组卡片共用两侧栏的定位与滚动规则。 */
        var hi;
        for (hi = 0; hi < leftRail.children.length; hi += 1) leftRail.children[hi].classList.add('dr-home-only');
        for (hi = 0; hi < rightRail.children.length; hi += 1) rightRail.children[hi].classList.add('dr-home-only');
        leftRail.insertAdjacentHTML('beforeend', buildRouteRailHtml('left'));
        rightRail.insertAdjacentHTML('beforeend', buildRouteRailHtml('right'));
        var enteredCards = leftRail.querySelectorAll('.dr-card');
        for (hi = 0; hi < enteredCards.length; hi += 1) bindCardEnteredOnce(enteredCards[hi]);
        enteredCards = rightRail.querySelectorAll('.dr-card');
        for (hi = 0; hi < enteredCards.length; hi += 1) bindCardEnteredOnce(enteredCards[hi]);

        leftRail.addEventListener('click', onCardActionClick);
        rightRail.addEventListener('click', onCardActionClick);
        rightRail.addEventListener('change', onCalendarChange);
        calendarCardEl.addEventListener('wheel', onCalendarWheel, { passive: false });
        document.addEventListener('click', onCalendarOutsideClick);
        document.addEventListener('keydown', onCalendarKeydown);
        document.addEventListener('visibilitychange', onCalendarVisibility);

        document.body.appendChild(leftRail);
        document.body.appendChild(rightRail);
        /* 真实两侧栏已插入，同一帧摘掉首屏静态骨架 */
        clearSkeletonPlaceholders();
        bindReadTracking();
        initMusicTracking();
        bindRailScrollState(leftRail);
        bindRailScrollState(rightRail);

        initWeather();
        syncClock();
        watchHomeVisibility();
        calendarInitScroll();
        syncCalendarCard();
        scheduleRailScrollHints();
        watchWeatherVisibility();
        /* 电影模块：播放状态 / 观看历史变化时同步桌面卡片（只在桌面挂） */
        document.addEventListener('annie:movie-state', function () {
            syncMovieCards();
            syncMoviePlaylistCard();
        });
        document.addEventListener('annie:movie-history', function () { syncMovieHistoryCard(); });
        syncMovieCards();
        syncMovieHistoryCard();
        syncMoviePlaylistCard();
    }

    window.AnnieDesktopCards = {
        mount: mount,
        buildContextMenu: buildContextMenu,
    };
})();
