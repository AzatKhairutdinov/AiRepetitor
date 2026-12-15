//! Offline speech to text with the TinyASR engine (github.com/dkaraush/tinyasr). The engine and its
//! models are GPL-3.0-or-later; the worker runs on the Team's own machine and is not distributed.
//! The models come from `scripts/install-tinyasr-models.sh` and are never committed.

use crate::asr::{Audio, Segment, Speech};
use crate::media;
use crate::provider::CallError;
use std::{
    path::{Path, PathBuf},
    sync::{Arc, Mutex, PoisonError},
};
use tinyasr::{DEFAULT_BEAM, Files, Models, Transcription, Word};

/// The model id the API prices (at zero: the engine runs on the Team's own machine).
const MODEL: &str = "tinyasr";
const VAD_FILE: &str = "silero_vad.onnx";
/// The engine splits the big steps over this many threads at most.
const MAX_THREADS: usize = 4;

/// Profile language → model file and the engine's own code in it. One model serves several
/// languages. Serbian is read in Latin, the script of the stored texts. A language that is not
/// here goes to Whisper. `scripts/install-tinyasr-models.sh` must download every file listed.
const LANGUAGES: [(&str, &str, &str); 12] = [
    ("en", "en-ru-uk.tzf", "en"),
    ("ru", "en-ru-uk.tzf", "ru"),
    ("es", "en-es-it-pt.tzf", "es"),
    ("it", "en-es-it-pt.tzf", "it"),
    ("pt", "en-es-it-pt.tzf", "pt"),
    ("fr", "fr-de.tzf", "fr"),
    ("de", "fr-de.tzf", "de"),
    ("zh", "zh.tzf", "zh-Hans"),
    ("ja", "ja.tzf", "ja"),
    ("ko", "ko.tzf", "ko"),
    ("tr", "tr-az.tzf", "tr"),
    ("sr", "bg-sr-hr-bs-sl-mk.tzf", "sr_latn"),
];

/// The model file and the engine's language code for a Profile language.
fn model_for(language: &str) -> Option<(&'static str, &'static str)> {
    LANGUAGES
        .iter()
        .find(|(code, _, _)| code.eq_ignore_ascii_case(language))
        .map(|&(_, file, code)| (file, code))
}

/// The model in memory: one at a time, since a model takes about 50 MB.
type Loaded = Mutex<Option<(&'static str, Arc<Models>)>>;

pub struct TinyAsr {
    dir: PathBuf,
    loaded: Arc<Loaded>,
}

impl TinyAsr {
    pub fn new(dir: &Path) -> Self {
        Self {
            dir: dir.to_owned(),
            loaded: Arc::new(Mutex::new(None)),
        }
    }

    /// The release the install script wrote, when the models are installed.
    pub fn installed_release(&self) -> Option<String> {
        std::fs::read_to_string(self.dir.join("tinyasr.release"))
            .ok()
            .map(|r| r.trim().to_owned())
    }
}

impl Speech for TinyAsr {
    fn method(&self) -> &'static str {
        "tinyasr"
    }

    fn model(&self) -> &str {
        MODEL
    }

    async fn transcribe(
        &self,
        audio: &Audio<'_>,
        language: Option<&str>,
    ) -> Result<Vec<Segment>, CallError> {
        let Some((file, code)) = language.and_then(model_for) else {
            return Err(CallError::Final(format!(
                "no TinyASR model for the language {}",
                language.unwrap_or("(the job has none)")
            )));
        };
        let samples = media::decode_pcm(audio.path)
            .await
            .map_err(CallError::Retryable)?;
        let (dir, loaded) = (self.dir.clone(), Arc::clone(&self.loaded));
        tokio::task::spawn_blocking(move || recognise(&dir, &loaded, file, code, &samples))
            .await
            .map_err(|e| CallError::Retryable(format!("TinyASR stopped: {e}")))?
    }
}

/// Reads the whole chunk on this thread. The engine reports no errors of its own while decoding.
fn recognise(
    dir: &Path,
    loaded: &Loaded,
    file: &'static str,
    code: &str,
    samples: &[f32],
) -> Result<Vec<Segment>, CallError> {
    let models = models(dir, loaded, file)?;
    Ok(Transcription::new(&models, samples, &[code], DEFAULT_BEAM)
        .filter_map(|words| segment(&words))
        .collect())
}

/// The model of `file`, loaded on first use. A missing or damaged file does not get better by
/// trying again, so it is a final error.
fn models(dir: &Path, loaded: &Loaded, file: &'static str) -> Result<Arc<Models>, CallError> {
    let mut slot = loaded.lock().unwrap_or_else(PoisonError::into_inner);
    if let Some((name, models)) = slot.as_ref()
        && *name == file
    {
        return Ok(Arc::clone(models));
    }
    let read = |name: &str| {
        std::fs::read(dir.join(name))
            .map_err(|e| CallError::Final(format!("{name} in {}: {e}", dir.display())))
    };
    let (asr, vad) = (read(file)?, read(VAD_FILE)?);
    let mut models = Models::load(Files {
        asr: &asr,
        vad: &vad,
    })
    .map_err(|e| CallError::Final(format!("{file}: {e}")))?;
    models
        .set_threads(std::thread::available_parallelism().map_or(1, |n| n.get().min(MAX_THREADS)));
    let models = Arc::new(models);
    *slot = Some((file, Arc::clone(&models)));
    Ok(models)
}

/// One sentence of the engine as a segment that starts at its first word.
fn segment(words: &[Word]) -> Option<Segment> {
    let first = words.first()?;
    let mut text = String::new();
    for word in words {
        if !text.is_empty() && !word.join {
            text.push(' ');
        }
        text.push_str(&word.text);
    }
    let text = text.trim();
    (!text.is_empty()).then(|| Segment {
        start: f64::from(first.start),
        text: text.to_owned(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The commit of the engine and of its models; Cargo.toml and the install script must name it.
    const PINNED_COMMIT: &str = "169abbc3984a909935e89b4b538fa70844863233";
    const INSTALL_SCRIPT: &str = include_str!("../scripts/install-tinyasr-models.sh");

    fn word(text: &str, start: f32, join: bool) -> Word {
        Word {
            text: text.to_owned(),
            start,
            end: start + 0.5,
            join,
        }
    }

    #[test]
    fn every_language_of_a_profile_has_a_model() {
        for code in [
            "en", "es", "fr", "de", "it", "pt", "zh", "ja", "ko", "tr", "sr",
        ] {
            assert!(model_for(code).is_some(), "{code}");
        }
        assert_eq!(model_for("ru"), Some(("en-ru-uk.tzf", "ru")));
        assert_eq!(model_for("SR"), Some(("bg-sr-hr-bs-sl-mk.tzf", "sr_latn")));
    }

    #[test]
    fn a_language_without_a_model_has_none() {
        assert_eq!(model_for("pl"), None);
        assert_eq!(model_for(""), None);
    }

    #[test]
    fn the_install_script_downloads_every_model_the_worker_uses() {
        for (_, file, _) in LANGUAGES {
            assert!(INSTALL_SCRIPT.contains(&format!("{file}.gz")), "{file}");
        }
        assert!(INSTALL_SCRIPT.contains(&format!("{VAD_FILE}.gz")));
    }

    #[test]
    fn the_engine_and_its_models_are_pinned_to_one_commit() {
        assert!(include_str!("../Cargo.toml").contains(&format!("rev = \"{PINNED_COMMIT}\"")));
        assert!(INSTALL_SCRIPT.contains(&format!("commit={PINNED_COMMIT}")));
    }

    #[test]
    fn a_sentence_becomes_one_segment_at_its_first_word() {
        let words = [word("Привет,", 1.25, false), word("мир.", 1.75, false)];
        assert_eq!(
            segment(&words),
            Some(Segment {
                start: 1.25,
                text: "Привет, мир.".to_owned()
            })
        );
    }

    #[test]
    fn joined_words_have_no_space_before_them() {
        let words = [word("你", 0.0, true), word("好", 0.5, true)];
        assert_eq!(segment(&words).unwrap().text, "你好");
    }

    #[test]
    fn no_words_make_no_segment() {
        assert_eq!(segment(&[]), None);
        assert_eq!(segment(&[word(" ", 0.0, false)]), None);
    }

    #[test]
    fn a_missing_model_is_a_final_error() {
        let dir = tempfile::tempdir().unwrap();
        let loaded = Mutex::new(None);
        let error = recognise(dir.path(), &loaded, "fr-de.tzf", "fr", &[0.0; 16_000]);
        assert!(matches!(error, Err(CallError::Final(e)) if e.contains("fr-de.tzf")));
    }

    #[test]
    fn the_installed_release_is_known_only_after_an_install() {
        let dir = tempfile::tempdir().unwrap();
        let engine = TinyAsr::new(dir.path());
        assert_eq!(engine.installed_release(), None);
        std::fs::write(dir.path().join("tinyasr.release"), "abc\n").unwrap();
        assert_eq!(engine.installed_release().as_deref(), Some("abc"));
    }
}
