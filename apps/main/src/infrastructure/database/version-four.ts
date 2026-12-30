/**
 * 演绎稿逐块写入。只有整集复核完成才切换当前版本，重新分析中断不覆盖上一版。
 */
export const versionFour = `
CREATE TABLE scripts (
  episode_id TEXT NOT NULL,
  rev INTEGER NOT NULL CHECK (rev > 0),
  source_rev INTEGER NOT NULL,
  task_id TEXT NOT NULL UNIQUE REFERENCES tasks(id),
  created_at INTEGER NOT NULL,
  completed_at INTEGER,
  PRIMARY KEY (episode_id, rev),
  FOREIGN KEY (episode_id, source_rev) REFERENCES episode_sources(episode_id, rev)
) STRICT;

CREATE TABLE script_lines (
  drama_id TEXT NOT NULL,
  episode_id TEXT NOT NULL,
  script_rev INTEGER NOT NULL,
  ordinal INTEGER NOT NULL CHECK (ordinal > 0),
  start_offset INTEGER NOT NULL CHECK (start_offset >= 0),
  end_offset INTEGER NOT NULL CHECK (end_offset > start_offset),
  kind TEXT NOT NULL CHECK (kind IN ('narration','dialogue','thought','message','broadcast','note')),
  speaker TEXT NOT NULL CHECK (speaker IN ('unknown','narrator','character')),
  character_id TEXT,
  candidate TEXT,
  suggestion TEXT,
  issue TEXT,
  excluded TEXT CHECK (excluded IS NULL OR json_valid(excluded)),
  PRIMARY KEY (episode_id, script_rev, ordinal),
  UNIQUE (episode_id, script_rev, start_offset),
  FOREIGN KEY (drama_id, episode_id) REFERENCES episodes(drama_id, id),
  FOREIGN KEY (episode_id, script_rev) REFERENCES scripts(episode_id, rev),
  FOREIGN KEY (drama_id, character_id) REFERENCES characters(drama_id, id),
  CHECK ((speaker='character') = (character_id IS NOT NULL)),
  CHECK (speaker <> 'unknown' OR issue IS NOT NULL)
) STRICT;
CREATE INDEX lines_by_character ON script_lines(drama_id, character_id, episode_id, script_rev);
PRAGMA user_version = 4;
`;
