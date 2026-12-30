<template>
  <section class="page page-chapter-review">
    <template v-if="drama && book">
      <header class="page__header page-chapter-review__header">
        <base-button variant="ghost" icon="ChevronLeft" @click="handleBack">返回作品</base-button>
        <h1>{{ book.confirmed ? '整本原稿' : '章节确认' }}</h1>
        <base-button
          v-if="current"
          variant="ghost"
          :icon="fullText ? 'List' : 'BookOpen'"
          @click="fullText = !fullText"
        >
          {{ fullText ? '返回章节' : '原稿全文' }}
        </base-button>
        <base-button
          v-if="!book.confirmed"
          variant="primary"
          icon="Check"
          :disabled="!current || !!firstEmpty"
          @click="confirming = true"
        >
          {{ current ? '确认生成 ' + chapters.length + ' 集' : '确认生成剧集' }}
        </base-button>
      </header>

      <div class="page__body page-chapter-review__layout">
        <aside class="chapter-index" aria-label="章节目录">
          <div class="chapter-index__book">
            <novel-cover class="chapter-index__cover" :title="drama.dramaTitle" :cover="drama.cover" />
            <div>
              <strong :title="drama.dramaTitle">{{ drama.dramaTitle }}</strong>
              <small>共 {{ chapters.length }} 章 · {{ total }} 字</small>
            </div>
          </div>
          <base-input v-model="keyword" icon="Search" clearable placeholder="搜索章节标题" aria-label="搜索章节标题" />
          <div class="chapter-index__head">
            <strong>章节目录</strong>
            <base-button v-if="!book.confirmed" variant="ghost" size="sm" icon="BookmarkPlus" @click="picking = true">
              补标章节
            </base-button>
          </div>
          <base-scrollbar :key="keyword">
            <div ref="list" class="chapter-index__list">
              <button
                v-for="item in filtered"
                :key="item.start"
                type="button"
                class="chapter-index__row"
                :aria-current="item.start === preview?.start ? 'true' : undefined"
                @click="handleSelect(item.start)"
              >
                <span :title="item.title">{{ item.title }}</span>
                <small v-if="item.count">{{ item.count.toLocaleString() }} 字</small>
                <small v-else class="chapter-index__warning">无正文</small>
              </button>
              <p v-if="!filtered.length">{{ chapters.length ? '没有匹配的章节' : '暂未识别到章节' }}</p>
            </div>
          </base-scrollbar>
        </aside>

        <article class="chapter-reader">
          <div class="chapter-reader__head">
            <h2 :title="preview?.title ?? book.file.name">
              {{ preview?.title ?? book.file.name }}
            </h2>
            <small>{{ preview?.count.toLocaleString() ?? total }} 字</small>
            <base-button
              v-if="!book.confirmed && preview"
              variant="ghost"
              size="sm"
              icon="BookmarkMinus"
              @click="removing = true"
            >
              取消标记
            </base-button>
          </div>
          <div v-if="!fullText && plan && (plan.removed || plan.candidates.length)" class="chapter-reader__cleanup">
            <base-icon icon="Sparkles" :size="16" />
            <span>清洗预览 · 全书已略过 {{ plan.removed }} 行</span>
            <cleanup-review
              v-if="plan.candidates.length"
              v-model="approved"
              :drama-id="drama.id"
              :book="book"
              :candidates="plan.candidates"
            />
          </div>
          <div v-if="!current || firstEmpty" class="chapter-reader__alert" role="status">
            <base-icon icon="CircleAlert" />
            <template v-if="!current">未识别到章节，请用「补标章节」选择原稿中的标题行。</template>
            <template v-else-if="firstEmpty">
              有章节缺少正文，请核对标题标记。
              <base-button size="sm" variant="ghost" @click="handleSelect(firstEmpty.start)">定位章节</base-button>
            </template>
          </div>
          <div class="page__body">
            <base-scrollbar :key="preview?.start ?? 'original'">
              <details v-if="skipped.length" class="chapter-reader__skipped">
                <summary>查看本章略过的 {{ skipped.length }} 行</summary>
                <p v-for="(line, i) in skipped" :key="i">{{ line }}</p>
              </details>
              <div class="chapter-reader__text">{{ preview?.script ?? book.text }}</div>
            </base-scrollbar>
          </div>
          <footer class="chapter-reader__footer">
            <span><base-icon icon="BookOpen" />{{ book.confirmed ? '原稿只读' : '按原著顺序，每章生成一集' }}</span>
            <template v-if="preview">
              <base-button
                variant="ghost"
                size="sm"
                icon="ChevronLeft"
                :disabled="!position"
                @click="handleSelect(chapters[position - 1].start)"
                >上一章</base-button
              >
              <small>{{ position + 1 }} / {{ chapters.length }}</small>
              <base-button
                variant="ghost"
                size="sm"
                :disabled="position === chapters.length - 1"
                @click="handleSelect(chapters[position + 1].start)"
                >下一章<base-icon icon="ChevronRight"
              /></base-button>
            </template>
          </footer>
        </article>
      </div>

      <template v-if="!book.confirmed">
        <heading-picker v-model="picking" :book="book" @select="handleMark($event, true)" />
        <base-dialog v-if="current" v-model="removing" title="取消章节标记？">
          <div class="page-chapter-review__message">
            「{{ current?.title }}」将不再单独成集。标题和正文会{{
              position ? '并入上一章' : '保留在原稿开头，不计入剧集'
            }}，可以随时重新补标。
          </div>
          <template #footer>
            <base-button @click="removing = false">保留标记</base-button>
            <base-button variant="primary" @click="handleMark(current.start, false)">取消标记</base-button>
          </template>
        </base-dialog>
        <base-dialog v-model="confirming" :title="'确认生成 ' + chapters.length + ' 集？'">
          <div class="page-chapter-review__message">
            按原著顺序，每章生成一集{{
              drama.episodes.length ? '，追加到已有 ' + drama.episodes.length + ' 集之后' : ''
            }}。生成后可回看原稿，章节目录将锁定。
            <p v-if="plan?.removed">将按清洗预览略过 {{ plan.removed }} 行，原稿全文保留。</p>
            <p v-if="plan && plan.candidates.length > approved.length">未勾选的疑似杂讯将保留在剧集中。</p>
            <p v-if="prefix">首章前的 {{ prefix.length.toLocaleString() }} 个字符仅保留在原稿中，不生成剧集。</p>
          </div>
          <template #footer>
            <base-button @click="confirming = false">继续核对</base-button>
            <base-button variant="primary" @click="handleConfirm">生成剧集</base-button>
          </template>
        </base-dialog>
      </template>
    </template>
    <sound-empty v-else class="page__empty" title="找不到这份原稿">
      <base-button variant="ghost" @click="router.replace({ name: 'dramas' })">查看全部作品</base-button>
    </sound-empty>
  </section>
</template>

<script setup lang="ts">
import NovelCover from '@/components/business/novel-cover/index.vue';
import SoundEmpty from '@/components/business/sound-empty/index.vue';
import HeadingPicker from './components/heading-picker/index.vue';
import CleanupReview from './components/cleanup-review/index.vue';
import { useChapterReview } from './composables/use-chapter-review';

const router = useRouter();
const list = useTemplateRef<HTMLDivElement>('list');
const {
  drama,
  book,
  plan,
  skipped,
  approved,
  keyword,
  fullText,
  picking,
  removing,
  confirming,
  chapters,
  filtered,
  position,
  current,
  preview,
  firstEmpty,
  prefix,
  total,
  handleSelect,
  handleMark,
  handleBack,
  handleConfirm,
} = useChapterReview();

watch(
  [preview, keyword],
  () => {
    list.value?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  },
  { flush: 'post' }
);
</script>

<style lang="scss" src="./index.scss" scoped></style>
