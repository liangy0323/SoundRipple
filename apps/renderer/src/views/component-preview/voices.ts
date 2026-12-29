import type { Voice } from '@/types';
import jade from '@/assets/images/voices/jade.webp';
import dusk from '@/assets/images/voices/dusk.webp';
import iris from '@/assets/images/voices/iris.webp';
import petal from '@/assets/images/voices/petal.webp';
import glacier from '@/assets/images/voices/glacier.webp';
import tide from '@/assets/images/voices/tide.webp';
import agate from '@/assets/images/voices/agate.webp';
import ember from '@/assets/images/voices/ember.webp';

/**
 * 只在开发工作台加载，便于检查筛选、滚动和同名音色。
 */
const voice = (
  id: string,
  name: string,
  age: string,
  gender: string,
  style: string,
  avatar: string,
  source: Voice['source'] = 'system'
): Voice => ({
  id,
  name,
  age,
  gender,
  style,
  avatar,
  source,
});

export const previewVoices: readonly Voice[] = [
  voice('qinghe', '清禾', '青年', '女声', '温柔通透，适合散文与情感旁白', jade),
  voice('yanzhou', '砚舟', '中年', '男声', '低沉醇厚，适合悬疑故事讲述', dusk),
  voice('xingye', '星野', '少年', '男声', '明亮清爽，带一点少年意气', glacier),
  voice('wanning', '晚宁', '青年', '女声', '轻柔细腻，亲密自然的耳语感', petal),
  voice('jiangchuan', '江川', '青年', '男声', '沉稳干净，节奏舒缓的叙事声线', tide),
  voice('suyin', '素音', '中年', '女声', '知性从容，适合人文纪录片', iris),
  voice('qingshan', '青山', '老年', '男声', '沧桑微哑，富有岁月感的讲述', agate),
  voice('xiaoman', '小满', '儿童', '女声', '天真活泼，适合童话与绘本', ember),
  voice('chengfeng', '乘风', '青年', '男声', '清朗有力，适合武侠与冒险对白', jade),
  voice('mingyue', '明月', '少年', '女声', '清甜俏皮，语调轻快灵动', iris),
  voice('yuanshan', '远山', '中年', '男声', '浑厚克制，适合历史与纪实旁白', glacier),
  voice('yuntang', '云棠', '中年', '女声', '温润带笑，擅长自然生活对白', dusk),
  voice('hedeng', '河灯', '青年', '女声', '空灵清冷，适合古风与奇幻故事', tide),
  voice('beichen', '北辰', '青年', '男声', '冷静疏离，短句干脆有力', agate),
  voice('ahe', '阿禾', '儿童', '男声', '好奇淘气，充满想象力', petal),
  voice('songnian', '松年', '老年', '男声', '慢条斯理，带有说书人的抑扬', ember),
  voice('shuyu', '舒雨', '青年', '女声', '自然松弛，适合睡前电台', jade),
  voice('wenxi', '闻溪', '少年', '女声', '干净轻盈，适合校园对白', glacier),
  voice('shenlin', '深林', '中年', '男声', '沙哑粗粝，富有戏剧张力', dusk),
  voice('guizhi', '桂枝', '老年', '女声', '和蔼亲切，家常絮语般的讲述', petal),
  voice('yanli', '言礼', '青年', '男声', '咬字清晰，适合知识讲解', iris),
  voice('jiangyu', '江屿', '少年', '男声', '明快率真，充满青春活力', tide),
  voice('yunshu', '云舒', '中年', '女声', '沉静柔和，适合长篇小说', agate),
  voice('chixia', '迟夏', '青年', '女声', '热情明媚，语气自然有感染力', ember),
  voice('house', '半间古屋 · 旁白', '中年', '男声', '低沉舒缓，句尾稍作停顿', jade, 'clone'),
  voice('sunset', '落日来信 · 林夕', '青年', '女声', '轻柔细腻，带一点气声', dusk, 'clone'),
  voice('tide', '潮汐之下 · 船长', '老年', '男声', '沙哑厚重，海边老船长的声线', tide, 'clone'),
  voice('rain', '雨夜 · 掌柜', '中年', '女声', '温润微哑，尾音带笑', iris, 'clone'),
];
