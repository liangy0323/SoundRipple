import { analyzeScript, studioSpeakers, voiceSnapshot } from '@/utils';
import type { useStudioStore } from '@/stores';
import type { CreationActivity, Drama, DramaEpisode } from '@/types';

export { previewVoices } from './voices';

const excerpts: Record<string, string[]> = {
  sunset: ['末班车开出站台时，晚霞刚好漫过铁轨。', '顾宁把信封翻到背面，寄件人的位置只画了一枚太阳。'],
  tide: ['开船前，码头的雾笛响了三次。'],
  island: [
    '渡船靠岸时，岛上没有一盏灯。',
    '客人把一张旧船票推到桌子中央。',
    '雾里传来拐杖敲击石板的声音。',
    '一只纸船顺着雨水漂到门前。',
    '窗外传来两短一长的敲击声。',
    '潮水退去，露出一排向海里延伸的脚印。',
    '天边泛白，钟声仍未响起。',
    '船离开码头时，岛上的灯一盏接一盏亮了。',
  ],
  courtyard: [
    '铺子里的钟停在了同一分钟。',
    '他把长针往回拨了一格。',
    '街角的梧桐树又长出了新叶。',
    '门铃响了，来人捧着一只怀表。',
    '午后的阳光落在柜台上。',
    '他们约好在整点之前回来。',
    '抽屉深处躺着一枚铜钥匙。',
    '细小的齿轮重新咬合。',
    '小满那天，巷子里下了一整夜的雨。',
    '时针越过十二，店门缓缓打开。',
  ],
};

/**
 * 长篇示例按集序生成独立记录，前几集提供标题和原稿，便于验证跨集切换。
 */
const episodes = (id: string, count: number, titles: string[], sample?: DramaEpisode): DramaEpisode[] =>
  Array.from({ length: count }, (_, index) => {
    const key = id + '-' + (index + 1);
    if (sample?.id === key) return sample;
    const title = titles[index];
    return {
      id: key,
      script: excerpts[id]?.[index],
      episodeTitle: '第' + ('一二三四五六七八九十'[index] ?? index + 1) + '集' + (title ? ' · ' + title : ''),
    };
  });

/**
 * 侧栏和工作台共用的预览数据，只在开发构建中加载。
 */
export const previewDramas: readonly Drama[] = [
  {
    id: 'old-house',
    dramaTitle: '半间古屋',
    cover: 'door',
    edited: '12 分钟前编辑',
    latestId: 'old-house-1',
    episodes: episodes(
      'old-house',
      128,
      ['偏航', '山路尽头', '屋檐下的铃声', '半张照片', '夜访', '旧日回声', '阁楼', '雨停之前'],
      {
        id: 'old-house-1',
        episodeTitle: '第一集 · 偏航',
        duration: 206,
        script:
          '车灯照到路牌的时候，林远才发现，导航上的那条路早就消失了。\n\n“再往前开一点。”后座传来一个声音。\n\n林远握紧方向盘，问道：“这条路，你走过？”\n\n“走过。”沈知夏说，“很久以前，外公就住在这里。”\n\n雾里亮起一盏灯。石桥那头，周伯提着灯笼向他们招手。\n\n周伯喊道：“别过桥！水涨上来了！”\n\n林远一脚踩下刹车。车里的钟，忽然停在了十一点十七分。',
      }
    ),
    characters: [
      { id: 'lin', name: '林远', role: 'lead', voiceId: 'jiangchuan', description: '误入山路的旅人' },
      { id: 'shen', name: '沈知夏', role: 'lead', voiceId: 'qinghe', description: '坐在后排的陌生乘客' },
      { id: 'zhou', name: '周伯', role: 'supporting', voiceId: 'qingshan', description: '古屋的守门人' },
    ],
  },
  {
    id: 'sunset',
    dramaTitle: '落日来信',
    cover: 'letter',
    edited: '昨天 21:36 编辑',
    narratorVoiceId: 'yanzhou',
    latestId: 'sunset-3',
    episodes: episodes('sunset', 36, ['最后一班车', '寄件人', '未寄出的信', '邮戳', '夏日终曲'], {
      id: 'sunset-3',
      episodeTitle: '第三集 · 未寄出的信',
      duration: 494,
      script: '那封信在抽屉里躺了七年，信封上只有收件人的名字。',
    }),
    characters: [{ id: 'ning', name: '顾宁', role: 'lead', voiceId: 'qinghe', description: '旧街邮局的投递员' }],
  },
  {
    id: 'tide',
    dramaTitle: '潮汐之下',
    cover: 'tide',
    edited: '3 天前编辑',
    narratorVoiceId: 'yanzhou',
    latestId: 'tide-2',
    episodes: episodes('tide', 12, ['离港', '远方的灯塔', '暗流', '失联', '风暴眼', '海图'], {
      id: 'tide-2',
      episodeTitle: '第二集 · 远方的灯塔',
      duration: 348,
      script: '夜里十一点，船长看见远处的灯塔忽然闪了三下。',
    }),
    characters: [{ id: 'captain', name: '船长', role: 'lead', voiceId: 'tide', description: '熟悉这片海域的领航员' }],
  },
  {
    id: 'island',
    dramaTitle: '雾岛来客',
    cover: 'tide',
    edited: '5 天前编辑',
    narratorVoiceId: 'yanzhou',
    latestId: 'island-8',
    episodes: episodes('island', 8, ['靠岸', '来客', '雾中人', '纸船', '暗号', '退潮', '天亮之前', '归航']),
    characters: [],
  },
  {
    id: 'courtyard',
    dramaTitle: '巷尾的钟表铺',
    cover: 'door',
    edited: '上周编辑',
    narratorVoiceId: 'yanzhou',
    latestId: 'courtyard-10',
    episodes: episodes('courtyard', 24, [
      '停摆',
      '回拨',
      '老街',
      '客人',
      '午后',
      '约定',
      '失物',
      '齿轮',
      '小满',
      '时针',
    ]),
    characters: [],
  },
  {
    id: 'paper',
    dramaTitle: '纸上的春天',
    cover: 'letter',
    edited: '两周前编辑',
    episodes: [],
    characters: [],
  },
];

/**
 * 仅在注入开发样例时恢复示例演绎稿。集序和试听时长不参与实际制作状态判断。
 */
export const seedPreviewSessions = (studio: ReturnType<typeof useStudioStore>): void => {
  const finished: Record<string, number> = { sunset: 2, tide: 1, island: 8, courtyard: 9 };
  for (const drama of previewDramas) {
    const count = finished[drama.id];
    if (!count || !studio.dramas.includes(drama)) continue;
    const speakers = studioSpeakers(drama);
    for (const [index, episode] of drama.episodes.slice(0, count + 1).entries()) {
      const session = studio.getSession(drama.id, episode.id);
      session.lines = analyzeScript(episode.script ?? '', speakers);
      session.stage = index === count ? 'review' : 'done';
      if (session.stage === 'done') session.voiceSnapshot = voiceSnapshot(session.lines, speakers);
    }
  }
};

/**
 * 固定种子生成近两年的创作记录，切换年份后保持一致。
 */
export const createPreviewActivity = (): CreationActivity => {
  const today = new Date();
  const records: Record<string, number> = {};
  let seed = 23131;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const start = Date.UTC(today.getFullYear() - 1, 0, 1);
  const end = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  for (let day = start; day <= end; day += 86400000) {
    if (random() < 0.42 + 0.22 * Math.cos((day / 86400000) * 0.085) || day === end) {
      records[new Date(day).toISOString().slice(0, 10)] = 1 + Math.floor(random() ** 1.6 * 4);
    }
  }
  return records;
};
