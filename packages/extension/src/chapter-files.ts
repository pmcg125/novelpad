import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";

/** 已有文件即使无法解析为章节，也不能被新章节覆盖。 */
export async function availableChapterOrder(directory: string, start: number): Promise<number> {
  let names: string[];
  try {
    names = await readdir(directory);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return start;
    throw error;
  }
  const existing = new Set(names.map((name) => name.toLowerCase()));
  let order = start;
  while (existing.has(`${String(order).padStart(3, "0")}.md`)) order++;
  return order;
}

/** 独占创建防止检查后、写入前出现的新文件被覆盖。 */
export async function writeNewChapter(file: string, content: string): Promise<void> {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content, { encoding: "utf8", flag: "wx" });
}
