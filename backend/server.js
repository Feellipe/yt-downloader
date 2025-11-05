// server.js

const express = require('express');
const cors = require('cors');
const { YtDlp } = require('ytdlp-nodejs');
const ytdlp = new YtDlp();
const ffmpeg = require('fluent-ffmpeg');
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;
const path = require('path');
const os = require('os');
const fs = require('fs');

ffmpeg.setFfmpegPath(ffmpegPath);

const app = express();
app.use(cors({ exposedHeaders: ['Content-Disposition'] }));
app.use(express.json());

const downloadProgress = {};

app.get('/info', async (req, res) => {
  try {
    const info = await ytdlp.getInfoAsync(req.query.url, { flatPlaylist: true });
    res.json({
      title: info.title,
      thumbnail: info.thumbnails[0].url,
      duration: info.duration || 0
    });
  } catch (err) {
    console.error('Error getting info:', err.message);
    res.status(500).send('Failed to get info: ' + err.message);
  }
});

app.post('/download', async (req, res) => {
  const { url, format, downloadId } = req.body;
  const tmp = os.tmpdir();
  const webmPath = path.join(tmp, `${downloadId}.webm`);
  const outPath = path.join(tmp, `${downloadId}.${format}`);

  try {
    const info = await ytdlp.getInfoAsync(url);
    const title = info.title.replace(/[^\w\s]/gi, '');
    downloadProgress[downloadId] = { status: 'downloading', progress: 0 };

      if (format === 'mp4') {
        // Try multiple format strategies with fallbacks
        let downloadSuccess = false;
        
        // Strategy 1: Best video + best audio with 24fps conversion
        try {
          // Download best video format to temporary file
          const tempVideoPath = path.join(tmp, `${downloadId}_temp.mp4`);
          await ytdlp.execAsync(
            [
              url,
              '-f', 'bestvideo+bestaudio/best',
              '--merge-output-format', 'mp4',
              '-o', tempVideoPath
            ],
            { onProgress: p => downloadProgress[downloadId].progress = p.percent * 0.4 }
          );
          
          // Convert to constant 24fps using FFmpeg
          await new Promise((resolve, reject) => {
            ffmpeg(tempVideoPath)
              .videoFilters('fps=24')
              .outputOptions(['-r 24', '-vsync cfr', '-c:v libx264'])
              .toFormat('mp4')
              .on('progress', prog => {
                downloadProgress[downloadId].progress = 40 + (prog.percent||0) * 0.6;
              })
              .on('error', (err, stdout, stderr) => {
                console.error('FFmpeg 24fps conversion error:', stderr);
                reject(err);
              })
              .on('end', () => {
                fs.unlink(tempVideoPath, ()=>{});
                resolve();
              })
              .save(outPath);
          });
          downloadSuccess = true;
        } catch (err) {
          console.warn('Strategy 1 failed:', err.message);
        
        // Strategy 2: Try webm download + 24fps conversion
        try {
          console.warn('Fallback to WebM download + 24fps conversion');
          // download best available format (not restricted to webm)
          await ytdlp.execAsync(
            [ url, '-f', 'best', '-o', webmPath ],
            { onProgress: p => downloadProgress[downloadId].progress = p.percent * 0.4 }
          );
          // Convert to constant 24fps using FFmpeg
          await new Promise((resolve, reject) => {
            ffmpeg(webmPath)
              .videoFilters('fps=24')
              .outputOptions(['-r 24', '-vsync cfr', '-c:v libx264'])
              .toFormat('mp4')
              .on('progress', prog => {
                downloadProgress[downloadId].progress = 40 + (prog.percent||0) * 0.6;
              })
              .on('error', (err, stdout, stderr) => {
                console.error('FFmpeg 24fps conversion error:', stderr);
                reject(err);
              })
              .on('end', () => {
                fs.unlink(webmPath, ()=>{});
                resolve();
              })
              .save(outPath);
          });
          downloadSuccess = true;
        } catch (err2) {
          console.warn('Strategy 2 failed:', err2.message);
          
          // Strategy 3: Try audio-only fallback with 24fps black video (as last resort)
          try {
            console.warn('Fallback to audio-only download with 24fps black video');
            await ytdlp.execAsync(
              [ url, '-f', 'bestaudio', '-o', webmPath ],
              { onProgress: p => downloadProgress[downloadId].progress = p.percent * 0.4 }
            );
            // Convert to mp4 with black video at constant 24fps
            await new Promise((resolve, reject) => {
              ffmpeg(webmPath)
                .input('color=black:s=1280x720')
                .inputOptions('-f lavfi')
                .videoFilters('fps=24')
                .outputOptions([
                  '-r 24',
                  '-vsync cfr',
                  '-c:v libx264',
                  '-c:a aac',
                  '-shortest'
                ])
                .toFormat('mp4')
                .on('progress', prog => {
                  downloadProgress[downloadId].progress = 40 + (prog.percent||0) * 0.6;
                })
                .on('error', (err, stdout, stderr) => {
                  console.error('FFmpeg audio-only error:', stderr);
                  reject(err);
                })
                .on('end', () => {
                  fs.unlink(webmPath, ()=>{});
                  resolve();
                })
                .save(outPath);
            });
            downloadSuccess = true;
          } catch (err3) {
            console.error('All mp4 strategies failed:', err3.message);
            throw new Error(`All download strategies failed: ${err3.message}`);
          }
        }
      }

      downloadProgress[downloadId] = { status: 'completed', progress: 100 };
      res.download(outPath, `${title}.mp4`, err => {
        fs.unlink(outPath, ()=>{});
        if (err) console.error('Download error:', err);
      });

    } else if (format === 'mp3') {
      // download audio to webm
      await ytdlp.execAsync(
        [ url, '-f', 'bestaudio/best', '-o', webmPath ],
        { onProgress: p => downloadProgress[downloadId].progress = p.percent * 0.4 }
      );
      // convert to mp3
      await new Promise((resolve, reject) => {
        ffmpeg(webmPath)
          .audioBitrate(128)
          .toFormat('mp3')
          .on('progress', prog => {
            downloadProgress[downloadId].progress = 40 + (prog.percent||0) * 0.6;
          })
          .on('error', (err, stdout, stderr) => {
            console.error('FFmpeg MP3 error:', stderr);
            reject(err);
          })
          .on('end', resolve)
          .save(outPath);
      });
      fs.unlink(webmPath, ()=>{});
      downloadProgress[downloadId] = { status: 'completed', progress: 100 };
      res.download(outPath, `${title}.mp3`, err => {
        fs.unlink(outPath, ()=>{});
        if (err) console.error('Download error:', err);
      });
    } else {
      return res.status(400).send('Invalid format');
    }
  } catch (err) {
    console.error('Pipeline error:', err);
    downloadProgress[downloadId] = { status: 'error', progress: 0 };
    [webmPath, outPath].forEach(f => fs.unlink(f, ()=>{}));
    res.status(500).send('Download failed: ' + err.message);
  }
});

app.get('/progress/:id', (req, res) => {
  res.json(downloadProgress[req.params.id] || { status: 'queued', progress: 0 });
});

app.get('/health', (req, res) => res.send('OK'));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`🚀 Server running on port ${PORT}`));
