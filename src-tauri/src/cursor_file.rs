// Single 32-bit CUR image. The XOR bitmap and one-bit transparency mask are bottom-up.
pub fn cursor_file(pixels: &[u8], hotspot: [u8;2], size:u8) -> Result<Vec<u8>, String> {
    let side = size as usize;
    if !(24..=80).contains(&size) || hotspot.iter().any(|v| *v>=size) || pixels.len() != side*side*4 || !pixels.chunks_exact(4).any(|p| p[3] > 128) {
        return Err("Invalid cursor image".into());
    }
    let stride = side.div_ceil(32)*4;
    let data = (pixels.len()+stride*side) as u32;
    let mut bytes = vec![0,0,2,0,1,0,size,size,0,0,hotspot[0],0,hotspot[1],0];
    for n in [40+data,22,40,size as u32,2*size as u32,0x00200001,0,data,0,0,0,0] {
        bytes.extend(n.to_le_bytes());
    }
    let mut mask = vec![0u8;stride*side];
    for (y,row) in pixels.chunks_exact(side*4).rev().enumerate() {
        for (x,p) in row.chunks_exact(4).enumerate() {
            bytes.extend([p[2],p[1],p[0],p[3]]);
            if p[3] == 0 { mask[y*stride+x/8] |= 128 >> (x%8); }
        }
    }
    bytes.extend(mask);
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_cursor_sizes() {
        for size in (24u8..=80).step_by(4) {
            let side = size as usize;
            let mut pixels = vec![0; side * side * 4];
            pixels[..4].copy_from_slice(&[1, 2, 3, 255]);
            let data = cursor_file(&pixels, [3, size - 1], size).unwrap();
            let word = |i: usize| u32::from_le_bytes(data[i..i+4].try_into().unwrap()) as usize;
            assert_eq!(&data[6..14], &[size, size, 0, 0, 3, 0, size - 1, 0]);
            assert_eq!(word(14) + 22, data.len());
            assert_eq!(word(18), 22);
            assert_eq!((word(26), word(30)), (side, 2 * side));
            let mask = 62 + pixels.len();
            assert_eq!(&data[mask - side*4..][..4], &[3, 2, 1, 255]);
            let stride = ((side + 31) / 32) * 4;
            assert_eq!(data.len(), mask + side * stride);
            assert_eq!(data[mask], 255);
            assert_eq!(data[data.len() - stride], 127);
        }
    }

    #[test]
    fn rejects_invalid_images() {
        let rgba = vec![255; 32*32*4];
        assert!(cursor_file(&rgba, [0, 32], 32).is_err());
        assert!(cursor_file(&rgba, [0, 0], 36).is_err());
        assert!(cursor_file(&[0; 32*32*4], [0, 0], 32).is_err());
    }
}
