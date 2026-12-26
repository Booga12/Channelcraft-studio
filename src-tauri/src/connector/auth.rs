// The code that ties an AI app's setup to this copy of the app, and how the two ends of the pipe
// prove they know it without sending it. It keeps out other people's programs on this PC and web
// pages. It can't keep out a program that already runs as the same user: that one can read the
// code from the AI app's own settings.

use crate::commands::CmdResult;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// The version of what goes through the pipe.
pub const PIPE_VERSION: u32 = 1;

/// The bridge's first line. The app says nothing before it.
#[derive(Serialize, Deserialize)]
pub struct Hello {
    pub v: u32,
    /// The AI app's name, to show in the top bar.
    pub app: String,
    pub nonce: String,
}

/// The app's answer: its own random number, and the proof that it knows the code.
#[derive(Serialize, Deserialize)]
pub struct Welcome {
    pub nonce: String,
    pub proof: String,
}

/// The bridge's proof.
#[derive(Serialize, Deserialize)]
pub struct Proof {
    pub proof: String,
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// 32 random bytes in hex: a new code, or the one-time number of a handshake.
pub fn random() -> CmdResult<String> {
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|e| format!("Windows gave no random numbers: {e}"))?;
    Ok(hex(&bytes))
}

/// Whether a text has the shape of `random` (so the parts of a proof always have the same length).
pub fn valid(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// The pipe's name follows from the code, so the two ends need no other way to find each other.
pub fn pipe_name(code: &str) -> String {
    let hash = hex(&Sha256::digest(format!("pipe-v1{code}")));
    format!(r"\\.\pipe\channelcraft-studio-{}", &hash[..32])
}

fn proof(side: &str, code: &str, first: &str, second: &str) -> String {
    hex(&Sha256::digest(format!("{side}|{code}|{first}|{second}")))
}

pub fn app_proof(code: &str, bridge_nonce: &str, app_nonce: &str) -> String {
    proof("app", code, bridge_nonce, app_nonce)
}

pub fn bridge_proof(code: &str, app_nonce: &str, bridge_nonce: &str) -> String {
    proof("bridge", code, app_nonce, bridge_nonce)
}

/// Compares two proofs in a time that doesn't tell where they differ.
pub fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_are_random_and_valid() {
        let (a, b) = (random().unwrap(), random().unwrap());
        assert!(valid(&a) && valid(&b) && a != b);
        assert!(!valid("") && !valid(&a[1..]) && !valid(&a.to_uppercase().replace(|c: char| c.is_ascii_digit(), "A")));
        assert!(!valid(&"g".repeat(64)));
    }

    #[test]
    fn the_pipe_name_follows_the_code_and_hides_it() {
        let code = "ab".repeat(32);
        let name = pipe_name(&code);
        assert_eq!(name, pipe_name(&code));
        assert_ne!(name, pipe_name(&"cd".repeat(32)));
        assert!(name.starts_with(r"\\.\pipe\channelcraft-studio-") && !name.contains(&code[..32]));
        assert_eq!(name.len(), r"\\.\pipe\channelcraft-studio-".len() + 32);
    }

    #[test]
    fn proofs_need_the_code_and_the_right_side() {
        let (code, other, a, b) = ("1".repeat(64), "2".repeat(64), "3".repeat(64), "4".repeat(64));
        assert!(same(&app_proof(&code, &b, &a), &app_proof(&code, &b, &a)));
        assert!(!same(&app_proof(&code, &b, &a), &app_proof(&other, &b, &a)));
        // One side's proof is no use to the other, even with the same numbers.
        assert!(!same(&app_proof(&code, &a, &b), &bridge_proof(&code, &a, &b)));
        assert!(!same(&app_proof(&code, &a, &b), &app_proof(&code, &b, &a)));
        assert!(!same("", "a") && !same("ab", "ac"));
    }
}
