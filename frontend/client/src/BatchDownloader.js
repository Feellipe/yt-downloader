import React, { useState, useEffect } from 'react';
import axios from 'axios';

const STATUS_COLORS = {
  queued: '#f0f0f0',
  downloading: '#e3f2fd',
  converting: '#fff8e1',
  completed: '#e8f5e9',
  error: '#ffebee'
};

const STATUS_TEXTS = {
  queued: 'Queued',
  downloading: 'Downloading',
  converting: 'Converting',
  completed: 'Completed',
  error: 'Error'
};

const BatchDownloader = () => {
  const [urlInput, setUrlInput] = useState('');
  const [mp3List, setMp3List] = useState([]);
  const [mp4List, setMp4List] = useState([]);
  const [isFetching, setIsFetching] = useState(false);

  const addToList = async (format) => {
    if (!urlInput.trim()) return;
    
    setIsFetching(true);
    try {
      const response = await axios.get('http://localhost:5000/info', {
        params: { url: urlInput }
      });
      
      const newItem = {
        id: Date.now(),
        url: urlInput,
        title: response.data.title,
        thumbnail: response.data.thumbnail,
        duration: formatDuration(response.data.duration),
        status: 'queued',
        format,
        progress: 0,
        downloadId: `dl-${Date.now()}`
      };
      
      if (format === 'mp3') {
        setMp3List(prev => [...prev, newItem]);
      } else {
        setMp4List(prev => [...prev, newItem]);
      }
      
      setUrlInput('');
    } catch (error) {
      console.error('Error fetching video info:', error);
      alert('Failed to get video information');
    } finally {
      setIsFetching(false);
    }
  };

  const formatDuration = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const removeFromList = (format, id) => {
    if (format === 'mp3') {
      setMp3List(prev => prev.filter(item => item.id !== id));
    } else {
      setMp4List(prev => prev.filter(item => item.id !== id));
    }
  };

  const downloadItem = async (item) => {
    try {
      // Update status to downloading
      updateItemStatus(item.format, item.id, 'downloading');
      
      const response = await axios({
        url: 'http://localhost:5000/download',
        method: 'POST',
        responseType: 'blob',
        data: {
          url: item.url,
          format: item.format,
          downloadId: item.downloadId
        }
      });

      // Create download link
      const cd = response.headers['content-disposition'] || '';
      const filenameMatch = cd.match(/filename="(.+)"/);
      const filename = filenameMatch
        ? filenameMatch[1]
        : `${item.title}.${item.format}`;

      const blob = new Blob([response.data]);
      const link = document.createElement('a');
      link.href = window.URL.createObjectURL(blob);
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();

      updateItemStatus(item.format, item.id, 'completed');
    } catch (error) {
      console.error('Download error:', error);
      updateItemStatus(item.format, item.id, 'error');
    }
  };

  const updateItemStatus = (format, id, status) => {
    if (format === 'mp3') {
      setMp3List(prev => prev.map(item => 
        item.id === id ? { ...item, status } : item
      ));
    } else {
      setMp4List(prev => prev.map(item => 
        item.id === id ? { ...item, status } : item
      ));
    }
  };

  const updateProgress = (format, id, progress) => {
    if (format === 'mp3') {
      setMp3List(prev => prev.map(item => 
        item.id === id ? { ...item, progress } : item
      ));
    } else {
      setMp4List(prev => prev.map(item => 
        item.id === id ? { ...item, progress } : item
      ));
    }
  };

  const downloadList = async (format) => {
    const list = format === 'mp3' ? mp3List : mp4List;
    
    for (const item of list) {
      if (item.status === 'queued' || item.status === 'error') {
        await downloadItem(item);
      }
    }
  };

  // Progress polling effect
  useEffect(() => {
    const interval = setInterval(() => {
      // Check progress for all active downloads
      [...mp3List, ...mp4List].forEach(item => {
        if (item.status === 'downloading' || item.status === 'converting') {
          axios.get(`http://localhost:5000/progress/${item.downloadId}`)
            .then(response => {
              updateProgress(item.format, item.id, response.data.progress);
              if (response.data.status !== item.status) {
                updateItemStatus(item.format, item.id, response.data.status);
              }
            })
            .catch(() => {
              updateItemStatus(item.format, item.id, 'error');
            });
        }
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [mp3List, mp4List]);

  const renderList = (list, format) => (
    <div className="list-section">
      <div className="list-header">
        <h3>{format.toUpperCase()} Downloads ({list.length})</h3>
        <button 
          onClick={() => downloadList(format)}
          disabled={!list.some(item => item.status === 'queued' || item.status === 'error')}
        >
          Download All
        </button>
      </div>
      
      <div className="list-container">
        {list.length === 0 ? (
          <div className="empty-list">No videos added</div>
        ) : (
          list.map(item => (
            <div 
              key={item.id} 
              className="list-item"
              style={{ backgroundColor: STATUS_COLORS[item.status] }}
            >
              <div className="item-header">
                <img 
                  src={item.thumbnail} 
                  alt="Thumbnail" 
                  className="thumbnail"
                  onError={(e) => e.target.src = 'https://via.placeholder.com/120x90?text=No+Thumbnail'}
                />
                <div className="item-info">
                  <a 
                    href={item.url} 
                    target="_blank" 
                    rel="noopener noreferrer"
                    className="item-title"
                  >
                    {item.title}
                  </a>
                  <div className="item-meta">
                    <span>{item.duration}</span>
                    <span className="status-badge" style={{ 
                      backgroundColor: STATUS_COLORS[item.status],
                      color: item.status === 'queued' ? '#333' : '#fff'
                    }}>
                      {STATUS_TEXTS[item.status]}
                    </span>
                  </div>
                </div>
              </div>
              
              <div className="item-progress">
                <div 
                  className="progress-bar" 
                  style={{ width: `${item.progress}%` }}
                />
                <span>{Math.round(item.progress)}%</span>
              </div>
              
              <div className="item-actions">
                {item.status === 'completed' ? (
                  <span className="completed-check">✓</span>
                ) : (
                  <>
                    <button 
                      onClick={() => downloadItem(item)}
                      disabled={item.status === 'downloading' || item.status === 'converting'}
                    >
                      {item.status === 'error' ? 'Retry' : 'Download'}
                    </button>
                    <button 
                      onClick={() => removeFromList(format, item.id)}
                      className="remove-btn"
                    >
                      ×
                    </button>
                  </>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );

  return (
    <div className="batch-downloader">
      <h1>YouTube Batch Downloader</h1>
      
      <div className="input-section">
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Paste YouTube URL"
          className="url-input"
        />
        <div className="add-buttons">
          <button 
            onClick={() => addToList('mp3')} 
            disabled={isFetching || !urlInput.trim()}
          >
            {isFetching ? 'Adding...' : 'Add To MP3 List'}
          </button>
          <button 
            onClick={() => addToList('mp4')} 
            disabled={isFetching || !urlInput.trim()}
          >
            {isFetching ? 'Adding...' : 'Add To MP4 List'}
          </button>
        </div>
      </div>

      <div className="lists-container">
        {renderList(mp3List, 'mp3')}
        {renderList(mp4List, 'mp4')}
      </div>
    </div>
  );
};

export default BatchDownloader;
