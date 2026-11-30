export interface ArticleView {
  id: string;
  feedId: string;
  feedTitle: string;
  title: string;
  link: string;
  authors: string[];
  published: string;
  summary: string;
  contentText: string;
  imageUrls: string[];
  isRead: boolean;
  isStarred: boolean;
  isSaved: boolean;
  translatedTitle?: string;
  translatedSummary?: string;
  translatedContent?: string;
}
