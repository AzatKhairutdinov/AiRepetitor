//! Speech to text behind one port. Whisper (the OpenAI-compatible `audio/transcriptions` endpoint)
//! is the default; the offline TinyASR engine (`tinyasr.rs`) reads first when the job asks for it,
//! and Whisper stays its backup.

use crate::api::Usage;
use crate::provider::{CallError, clip, send_json, with_retries};
use std::{path::Path, time::Duration};

/// A 10-minute chunk takes seconds; a long wait here eats the lease (30 minutes per hour of media).
const REQUEST_TIMEOUT: Duration = Duration::from_secs(120);

/// Tries again after a failed first try of the preferred engine, before the backup reads the chunk.
const PRIMARY_RETRIES: u32 = 2;

/// One recognised phrase; times in seconds from the start of the chunk.
#[derive(Debug, PartialEq)]
pub struct Segment {
    pub start: f64,
    pub text: String,
}

/// One chunk of a recording: the Ogg Opus file and its bytes.
pub struct Audio<'a> {
    pub path: &'a Path,
    pub ogg: &'a [u8],
}

/// A speech recognition engine.
pub trait Speech {
    /// What the job record shows as the method: "whisper" or "tinyasr".
    fn method(&self) -> &'static str;

    /// The model id the API prices.
    fn model(&self) -> &str;

    /// Transcribes one chunk. `language` is the ISO 639-1 code of the Profile, when the job has one.
    /// `CallError::Final` means that trying again gives the same.
    async fn transcribe(
        &self,
        audio: &Audio<'_>,
        language: Option<&str>,
    ) -> Result<Vec<Segment>, CallError>;
}

/// What read one chunk.
pub struct Read {
    pub segments: Vec<Segment>,
    pub method: &'static str,
    pub model: String,
    /// Why the backup read the chunk instead of the preferred engine; None when the preferred one did.
    pub fallback: Option<String>,
}

/// The chunk read by `engine` alone. Err carries the last error.
pub async fn read_alone(
    engine: &impl Speech,
    audio: &Audio<'_>,
    language: Option<&str>,
) -> Result<Read, String> {
    match engine.transcribe(audio, language).await {
        Ok(segments) => Ok(read_by(engine, segments, None)),
        Err(CallError::Final(e) | CallError::Retryable(e)) => Err(e),
    }
}

/// The chunk read by `primary`, with a bounded number of retries of a transient error; when it
/// still fails, or cannot read this chunk at all, by `backup`. Err carries the backup's error.
pub async fn read_with_backup(
    primary: &impl Speech,
    backup: &impl Speech,
    audio: &Audio<'_>,
    language: Option<&str>,
) -> Result<Read, String> {
    let mut why = String::new();
    for _ in 0..=PRIMARY_RETRIES {
        match primary.transcribe(audio, language).await {
            Ok(segments) => return Ok(read_by(primary, segments, None)),
            Err(CallError::Final(e)) => {
                why = e;
                break;
            }
            Err(CallError::Retryable(e)) => why = e,
        }
    }
    match backup.transcribe(audio, language).await {
        Ok(segments) => Ok(read_by(backup, segments, Some(why))),
        Err(CallError::Final(e) | CallError::Retryable(e)) => {
            Err(format!("{e} (after {}: {why})", primary.method()))
        }
    }
}

fn read_by(engine: &impl Speech, segments: Vec<Segment>, fallback: Option<String>) -> Read {
    Read {
        segments,
        method: engine.method(),
        model: engine.model().to_owned(),
        fallback,
    }
}

pub struct Whisper {
    http: reqwest::Client,
    base_url: String,
    api_key: String,
    model: String,
}

impl Whisper {
    pub fn new(http: reqwest::Client, base_url: &str, api_key: &str, model: &str) -> Self {
        Self {
            http,
            base_url: base_url.trim_end_matches('/').to_owned(),
            api_key: api_key.to_owned(),
            model: model.to_owned(),
        }
    }

    /// Transcribes one Ogg Opus chunk. The language is not set, so the model follows switches
    /// between languages. Err carries the last provider error after all retries.
    async fn run(&self, ogg: &[u8]) -> Result<Vec<Segment>, String> {
        with_retries(|| self.call(ogg))
            .await
            .map_err(|e| format!("{}: {e}", self.model))
    }

    async fn call(&self, ogg: &[u8]) -> Result<Vec<Segment>, CallError> {
        let file = reqwest::multipart::Part::bytes(ogg.to_vec())
            .file_name("chunk.ogg")
            .mime_str("audio/ogg")
            .map_err(|e| CallError::Final(e.to_string()))?;
        let form = reqwest::multipart::Form::new()
            .part("file", file)
            .text("model", self.model.clone())
            .text("response_format", "verbose_json")
            .text("timestamp_granularities[]", "segment")
            .text("temperature", "0");
        let answer = send_json(
            self.http
                .post(format!("{}/audio/transcriptions", self.base_url))
                .bearer_auth(&self.api_key)
                .timeout(REQUEST_TIMEOUT)
                .multipart(form),
        )
        .await?;
        let Some(segments) = answer["segments"].as_array() else {
            return Err(CallError::Retryable(format!(
                "no segments in the answer: {}",
                clip(&answer.to_string())
            )));
        };
        Ok(segments
            .iter()
            .filter_map(|s| {
                let text = s["text"].as_str()?.trim();
                (!text.is_empty()).then(|| Segment {
                    start: s["start"].as_f64().unwrap_or(0.0),
                    text: text.to_owned(),
                })
            })
            .collect())
    }
}

impl Speech for Whisper {
    fn method(&self) -> &'static str {
        "whisper"
    }

    fn model(&self) -> &str {
        &self.model
    }

    /// Whisper does its own retries, so an error here is the last one.
    async fn transcribe(
        &self,
        audio: &Audio<'_>,
        _language: Option<&str>,
    ) -> Result<Vec<Segment>, CallError> {
        self.run(audio.ogg).await.map_err(CallError::Final)
    }
}

/// Sums up what the engines spent on a job, one record per model.
pub fn bill(usage: &mut Vec<Usage>, model: &str, minutes: f64) {
    let index = usage.iter().position(|u| u.model == model);
    let record = match index {
        Some(i) => &mut usage[i],
        None => {
            usage.push(Usage::new(model));
            usage.last_mut().expect("a record was just added")
        }
    };
    record.audio_minutes = Some(record.audio_minutes.unwrap_or(0.0) + minutes);
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{cell::RefCell, collections::VecDeque};

    /// An engine that answers from a script and counts its calls.
    struct Scripted {
        method: &'static str,
        answers: RefCell<VecDeque<Result<Vec<Segment>, CallError>>>,
        calls: RefCell<u32>,
    }

    impl Scripted {
        fn new(method: &'static str, answers: Vec<Result<Vec<Segment>, CallError>>) -> Self {
            Self {
                method,
                answers: RefCell::new(answers.into()),
                calls: RefCell::new(0),
            }
        }

        fn calls(&self) -> u32 {
            *self.calls.borrow()
        }
    }

    impl Speech for Scripted {
        fn method(&self) -> &'static str {
            self.method
        }

        fn model(&self) -> &str {
            self.method
        }

        async fn transcribe(
            &self,
            _audio: &Audio<'_>,
            _language: Option<&str>,
        ) -> Result<Vec<Segment>, CallError> {
            *self.calls.borrow_mut() += 1;
            self.answers
                .borrow_mut()
                .pop_front()
                .expect("the engine was called more often than scripted")
        }
    }

    fn phrase(text: &str) -> Vec<Segment> {
        vec![Segment {
            start: 1.0,
            text: text.to_owned(),
        }]
    }

    fn audio() -> Audio<'static> {
        Audio {
            path: Path::new("chunk.ogg"),
            ogg: b"OggS",
        }
    }

    fn retryable(e: &str) -> Result<Vec<Segment>, CallError> {
        Err(CallError::Retryable(e.to_owned()))
    }

    #[tokio::test]
    async fn the_preferred_engine_reads_when_it_can() {
        let tiny = Scripted::new("tinyasr", vec![Ok(phrase("привет"))]);
        let whisper = Scripted::new("whisper", vec![]);
        let read = read_with_backup(&tiny, &whisper, &audio(), Some("sr"))
            .await
            .unwrap();
        assert_eq!(read.method, "tinyasr");
        assert_eq!(read.segments, phrase("привет"));
        assert_eq!(read.fallback, None);
        assert_eq!(whisper.calls(), 0);
    }

    #[tokio::test]
    async fn a_transient_error_is_tried_again_before_the_backup_reads() {
        let tiny = Scripted::new("tinyasr", vec![retryable("boom"), Ok(phrase("again"))]);
        let whisper = Scripted::new("whisper", vec![]);
        let read = read_with_backup(&tiny, &whisper, &audio(), None)
            .await
            .unwrap();
        assert_eq!(read.method, "tinyasr");
        assert_eq!(read.fallback, None);
        assert_eq!(tiny.calls(), 2);
        assert_eq!(whisper.calls(), 0);
    }

    #[tokio::test]
    async fn after_the_retries_the_backup_reads_and_says_why() {
        let tiny = Scripted::new(
            "tinyasr",
            vec![retryable("one"), retryable("two"), retryable("three")],
        );
        let whisper = Scripted::new("whisper", vec![Ok(phrase("backup"))]);
        let read = read_with_backup(&tiny, &whisper, &audio(), None)
            .await
            .unwrap();
        assert_eq!(read.method, "whisper");
        assert_eq!(read.segments, phrase("backup"));
        assert_eq!(read.fallback.as_deref(), Some("three"));
        assert_eq!(tiny.calls(), 1 + PRIMARY_RETRIES);
        assert_eq!(whisper.calls(), 1);
    }

    #[tokio::test]
    async fn a_chunk_the_engine_cannot_read_goes_to_the_backup_without_retries() {
        let tiny = Scripted::new(
            "tinyasr",
            vec![Err(CallError::Final("no model for pl".to_owned()))],
        );
        let whisper = Scripted::new("whisper", vec![Ok(phrase("backup"))]);
        let read = read_with_backup(&tiny, &whisper, &audio(), Some("pl"))
            .await
            .unwrap();
        assert_eq!(read.method, "whisper");
        assert_eq!(read.fallback.as_deref(), Some("no model for pl"));
        assert_eq!(tiny.calls(), 1);
    }

    #[tokio::test]
    async fn when_the_backup_fails_too_the_error_names_both() {
        let tiny = Scripted::new(
            "tinyasr",
            vec![Err(CallError::Final("no model".to_owned()))],
        );
        let whisper = Scripted::new(
            "whisper",
            vec![Err(CallError::Final("HTTP 503".to_owned()))],
        );
        let error = read_with_backup(&tiny, &whisper, &audio(), None)
            .await
            .err()
            .unwrap();
        assert_eq!(error, "HTTP 503 (after tinyasr: no model)");
    }

    #[tokio::test]
    async fn an_engine_alone_reports_its_method_and_error() {
        let whisper = Scripted::new("whisper", vec![Ok(phrase("hola"))]);
        let read = read_alone(&whisper, &audio(), None).await.unwrap();
        assert_eq!(read.method, "whisper");
        assert_eq!(read.fallback, None);
        let down = Scripted::new(
            "whisper",
            vec![Err(CallError::Final("HTTP 503".to_owned()))],
        );
        assert_eq!(
            read_alone(&down, &audio(), None).await.err().unwrap(),
            "HTTP 503"
        );
    }

    #[test]
    fn minutes_add_up_per_model() {
        let mut usage = Vec::new();
        bill(&mut usage, "tinyasr", 10.0);
        bill(&mut usage, "whisper", 2.5);
        bill(&mut usage, "tinyasr", 5.0);
        assert_eq!(usage.len(), 2);
        assert_eq!(usage[0].model, "tinyasr");
        assert_eq!(usage[0].audio_minutes, Some(15.0));
        assert_eq!(usage[1].audio_minutes, Some(2.5));
    }
}
