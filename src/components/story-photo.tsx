"use client";

import Link from "next/link";

import { useState } from "react";
import { copy } from "@/i18n/zh-CN";

export function StoryPhoto({
  museumId,
  photos,
  initialQuestion,
}: {
  initialQuestion: number;
  museumId: string;
  photos: { id: string; src: string }[];
}) {
  const [index, setIndex] = useState(0);
  const [question, setQuestion] = useState(initialQuestion);
  const nextQuestion = () => setQuestion((n) => (n + 1) % copy.gallery.storyQuestions.length);
  const [skipped, setSkipped] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const choices = photos.filter((photo) => !failed.includes(photo.id));
  if (skipped || !choices.length) return null;
  const current = index % choices.length;
  const photo = choices[current];
  const skipFailedPhoto = () => setFailed((ids) => [...ids, photo.id]);
  const query = new URLSearchParams({ museumId, photos: photo.id, prompt: String(question) });

  return (
    <div className="story-photo">
      <div className="story-print">
        <img
          key={photo.id}
          src={photo.src}
          fetchPriority="high"
          alt="尚未写进记忆的照片"
          onError={skipFailedPhoto}
          ref={(image) => {
            // The first request can fail before hydration attaches the error handler.
            if (image?.complete && !image.naturalWidth) skipFailedPhoto();
          }}
        />
        <div className="story-caption">
          <span>{copy.gallery.storyPhotos}</span>
          {choices.length > 1 && (
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setIndex((current + 1) % choices.length);
                nextQuestion();
              }}
            >
              <svg
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M20 4v6h-6M4 20v-6h6M4.5 9A8 8 0 0 1 20 10M19.5 15A8 8 0 0 1 4 14" />
              </svg>
              {copy.gallery.nextPhoto}
            </button>
          )}
        </div>
      </div>
      <div className="story-prompt">
        <h2 className="story-question" aria-live="polite" aria-atomic="true">
          <span key={question}>{copy.gallery.storyQuestions[question]}</span>
        </h2>
        <div className="story-actions">
          <Link prefetch={false} className="button-primary" href={`/memories/new?${query}`}>
            {copy.gallery.writeStory}
            <span aria-hidden="true">→</span>
          </Link>
          <button type="button" className="text-button" onClick={nextQuestion}>
            {copy.gallery.nextQuestion}
          </button>
          <button type="button" className="text-button" onClick={() => setSkipped(true)}>
            {copy.gallery.skipPhoto}
          </button>
        </div>
      </div>
    </div>
  );
}
