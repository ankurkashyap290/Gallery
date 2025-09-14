import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  Image,
  TouchableOpacity,
  StyleSheet,
  Dimensions,
  Platform,
  Alert,
} from 'react-native';
import Feather from 'react-native-vector-icons/Feather';
import { CameraRoll } from '@react-native-camera-roll/camera-roll';
import SavedPopup from './Popup';
import ImageZoom from 'react-native-image-pan-zoom';
import {
  check,
  request,
  openSettings,
  PERMISSIONS,
  RESULTS,
} from 'react-native-permissions';
import AsyncStorage from '@react-native-async-storage/async-storage';
import RNFS from 'react-native-fs';
import MediaStore from '@kunalukey/react-native-mediastore'; // For MediaStore deletions

const { width: screenWidth, height: screenHeight } = Dimensions.get('window');

const DetailScreen = ({ route, navigation }) => {
  const { group, image, allPhotos } = route.params;
  const initialPhotos =
    group?.data ||
    allPhotos ||
    (image
      ? [{ node: { image: { uri: image }, timestamp: Date.now() / 1000 } }]
      : []);
  const [photos, setPhotos] = useState(initialPhotos);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [favoritedIndices, setFavoritedIndices] = useState(new Set());
  const [showPopup, setShowPopup] = useState(false);
  const [memorySaved, setMemorySaved] = useState('0 MB');
  const [isZoomed, setIsZoomed] = useState(false);

  useEffect(() => {
    if (image && allPhotos?.length) {
      const startIndex = allPhotos.findIndex(
        item => item.node.image.uri === image,
      );
      if (startIndex >= 0) setCurrentIndex(startIndex);
    }
  }, [image, allPhotos]);

  const handleScroll = event => {
    const index = Math.round(event.nativeEvent.contentOffset.x / screenWidth);
    setCurrentIndex(index);
  };

  const toggleFavorite = index => {
    setFavoritedIndices(prev => {
      const newSet = new Set(prev);
      newSet.has(index) ? newSet.delete(index) : newSet.add(index);
      return newSet;
    });
  };

  const requestPermission = async () => {
    try {
      if (Platform.OS === 'android') {
        let permission =
          Platform.Version >= 33
            ? PERMISSIONS.ANDROID.READ_MEDIA_IMAGES
            : PERMISSIONS.ANDROID.READ_EXTERNAL_STORAGE;
        const result = await check(permission);
        if (result === RESULTS.DENIED) {
          const requestResult = await request(permission);
          if (requestResult !== RESULTS.GRANTED) {
            Alert.alert(
              'Permission Required',
              'Please enable photo access in Settings to manage photos.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Open Settings', onPress: openSettings },
              ],
            );
            return false;
          }
        } else if (result === RESULTS.BLOCKED) {
          Alert.alert(
            'Permission Blocked',
            'Photo access is blocked. Please enable it in Settings.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: openSettings },
            ],
          );
          return false;
        }
        return true;
      }
      return true; // iOS doesn't need storage perms for CameraRoll
    } catch (error) {
      console.error('Permission error:', error);
      return false;
    }
  };

  // Resolve content:// URI to a temporary file path for size calculation
  const resolveFilePath = async uri => {
    if (Platform.OS === 'android' && uri.startsWith('content://')) {
      try {
        const tempPath = `${RNFS.TemporaryDirectoryPath}/temp_image_${Date.now()}.jpg`;
        await RNFS.copyFile(uri, tempPath);
        return tempPath;
      } catch (error) {
        console.error('Error resolving content URI:', error);
        return uri; // Fallback to original URI
      }
    }
    return uri;
  };

  // Get file size of a single image
  const getImageFileSize = async uri => {
    try {
      let filePath = uri;
      if (Platform.OS === 'android' && uri.startsWith('content://')) {
        filePath = await resolveFilePath(uri);
      }
      const stats = await RNFS.stat(filePath);
      if (stats.isFile()) {
        return stats.size; // Size in bytes
      }
      console.warn(`Path ${filePath} is not a file`);
      return 0;
    } catch (error) {
      console.error('Error getting file size for', uri, ':', error);
      return 0; // Avoid fallbacks to ensure accurate sizes
    }
  };

  // Format file size
  const formatFileSize = bytes => {
    if (bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
  };

  // Calculate total size of multiple images
  const calculateTotalSize = async imageUris => {
    let totalSize = 0;
    for (const uri of imageUris) {
      const size = await getImageFileSize(uri);
      totalSize += size;
    }
    return totalSize;
  };

  // Save photo IDs to AsyncStorage
  const saveAllPhotoIds = async photoArray => {
    try {
      const ids = photoArray.map(photo => photo.node.id || photo.node.image.uri);
      await AsyncStorage.setItem('savedPhotoIds', JSON.stringify(ids));
    } catch (error) {
      console.error('Error saving photo IDs:', error);
    }
  };

  // Delete photos using MediaStore API
  // const deletePhotosWithMediaStore = async photoUris => {
  //   try {
  //     if (Platform.OS === 'android') {
  //       // Use MediaStore for Android 10+ (scoped storage compliant)
  //       const result = await MediaStore.deletePhotos(photoUris);
  //       return result;
  //     } else {
  //       // Fallback to CameraRoll for iOS
  //       await CameraRoll.deletePhotos(photoUris);
  //       return true;
  //     }
  //   } catch (error) {
  //     console.error('MediaStore deletion error:', error);
  //     Alert.alert(
  //       'Deletion Failed',
  //       'Could not delete photos. They will be hidden instead.',
  //       [{ text: 'OK', onPress: hideUnstarredPhotos }],
  //     );
  //     return false;
  //   }
  // };

  const deletePhotosWithMediaStore = async (photoUris) => {
  try {
    await CameraRoll.deletePhotos(photoUris);
    return true;
  } catch (error) {
    console.error("Deletion error:", error);
    return false;
  }
};

  const deleteUnstarredPhotos = async () => {
    try {
      const hasPermission = await requestPermission();
      if (!hasPermission) return;

      const unstarredPhotos = photos.filter(
        (_, index) => !favoritedIndices.has(index),
      );
      const unstarredUris = unstarredPhotos.map(item => item.node.image.uri);

      if (unstarredUris.length === 0) {
        Alert.alert('Nothing to delete', 'All photos are starred.');
        return;
      }

      const totalSize = await calculateTotalSize(unstarredUris);
      const formattedSize = formatFileSize(totalSize);

      Alert.alert(
        'Confirm Delete',
        `Are you sure you want to permanently delete ${unstarredUris.length} photo(s)? This will free up ${formattedSize} of storage.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete Permanently',
            style: 'destructive',
            onPress: async () => {
              const success = await deletePhotosWithMediaStore(unstarredUris);
              if (success) {
                const newPhotos = photos.filter((_, index) =>
                  favoritedIndices.has(index),
                );
                setPhotos(newPhotos);
                await saveAllPhotoIds(newPhotos);
                setFavoritedIndices(new Set());
                setCurrentIndex(0);
                setMemorySaved(formattedSize);
                setShowPopup(true);
                if (newPhotos.length === 0) {
                  setTimeout(() => navigation.goBack(), 1000);
                }
              }
            },
          },
        ],
      );
    } catch (error) {
      console.error('Delete photos error:', error);
      Alert.alert('Error', 'An error occurred while trying to delete photos.');
    }
  };

  const hideUnstarredPhotos = () => {
    const starredPhotos = photos.filter((_, index) =>
      favoritedIndices.has(index),
    );
    const hiddenCount = photos.length - starredPhotos.length;
    setPhotos(starredPhotos);
    setFavoritedIndices(new Set());
    setCurrentIndex(0);
    const estimatedSizePerPhoto = 2.5; // Fallback estimate
    const memorySavedAmount = formatFileSize(
      hiddenCount * estimatedSizePerPhoto * 1024 * 1024,
    );
    setMemorySaved(memorySavedAmount);
    setShowPopup(true);
    saveAllPhotoIds(starredPhotos); // Save remaining photo IDs
  };

  const keepAllPhotos = async () => {
    await saveAllPhotoIds(photos);
    Alert.alert('All Photos Kept', 'All photos will remain in your gallery.', [
      { text: 'OK', onPress: () => navigation.goBack() },
    ]);
  };

  const deleteSinglePhoto = async () => {
    const currentPhoto = photos[currentIndex];
    const isFavorited = favoritedIndices.has(currentIndex);

    if (isFavorited) {
      Alert.alert('Info', 'This photo is starred and will be kept.');
      return;
    }

    const hasPermission = await requestPermission();
    if (!hasPermission) return;

    const fileSize = await getImageFileSize(currentPhoto.node.image.uri);
    const formattedSize = formatFileSize(fileSize);

    Alert.alert(
      'Delete Photo',
      `Are you sure you want to delete this photo? This will free up ${formattedSize} of storage.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              const uri = currentPhoto.node.image.uri;
              const success = await deletePhotosWithMediaStore([uri]);
              if (success) {
                setPhotos([]);
                setFavoritedIndices(new Set());
                setCurrentIndex(0);
                setMemorySaved(formattedSize);
                setShowPopup(true);
                setTimeout(() => navigation.goBack(), 1000);
              }
            } catch (err) {
              console.error('Delete error:', err);
              Alert.alert('Error', 'Failed to delete the photo.');
            }
          },
        },
      ],
    );
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity onPress={() => navigation.goBack()}>
          <Feather name="arrow-left" size={20} color="#fff" />
        </TouchableOpacity>
        <View>
          {group?.date && <Text style={styles.dateText}>{group.date}</Text>}
          {photos[currentIndex]?.node.timestamp && (
            <Text style={styles.timeText}>
              {new Date(
                photos[currentIndex].node.timestamp * 1000,
              ).toLocaleTimeString()}
            </Text>
          )}
        </View>
        <Text style={styles.counterText}>
          {photos.length > 0 ? currentIndex + 1 : 0} of {photos.length}
        </Text>
      </View>
      {photos.length > 0 ? (
        <>
          <FlatList
            data={photos}
            horizontal
            pagingEnabled
            onScroll={handleScroll}
            scrollEventThrottle={16}
            scrollEnabled={!isZoomed}
            showsHorizontalScrollIndicator={false}
            keyExtractor={(_, idx) => idx.toString()}
            getItemLayout={(_, idx) => ({
              length: screenWidth,
              offset: screenWidth * idx,
              index: idx,
            })}
            renderItem={({ item, index }) => (
              <View style={styles.imageWrapper}>
                <ImageZoom
                  cropWidth={screenWidth}
                  cropHeight={screenHeight - 250}
                  imageWidth={screenWidth - 40}
                  imageHeight={400}
                  minScale={1}
                  maxScale={3}
                  enableSwipeDown={false}
                  enableCenterFocus
                  enableDoubleClickZoom
                  doubleClickInterval={250}
                  onMove={({ scale }) => setIsZoomed(scale > 1.01)}
                  onStartShouldSetPanResponder={evt =>
                    isZoomed || evt.nativeEvent.touches?.length > 1
                  }
                  onMoveShouldSetPanResponder={(_, gestureState) => {
                    const { dx, dy, numberActiveTouches } = gestureState;
                    if (numberActiveTouches > 1) return true;
                    if (isZoomed) return true;
                    return Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 10;
                  }}
                >
                  <Image
                    source={{ uri: item.node.image.uri }}
                    style={styles.fullImage}
                    resizeMode="contain"
                  />
                </ImageZoom>
                <TouchableOpacity
                  style={styles.starIcon}
                  onPress={() => toggleFavorite(index)}
                  activeOpacity={0.7}
                >
                  <Feather
                    name="star"
                    color={favoritedIndices.has(index) ? '#FFD700' : '#fff'}
                    size={22}
                  />
                </TouchableOpacity>
              </View>
            )}
          />
          <View style={styles.dotsContainer}>
            {photos.map((_, idx) => (
              <View
                key={idx}
                style={[styles.dot, currentIndex === idx && styles.activeDot]}
              />
            ))}
          </View>
          <View style={[styles.buttons, { marginBottom: isZoomed ? 20 : 50 }]}>
            {photos.length === 1 ? (
              <TouchableOpacity
                style={styles.deleteButton}
                onPress={deleteSinglePhoto}
              >
                <Feather name="trash-2" size={18} color="#fff" />
                <Text style={styles.buttonText}>Delete</Text>
              </TouchableOpacity>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.keepButton}
                  onPress={keepAllPhotos}
                  activeOpacity={0.8}
                >
                  <Feather name="star" size={18} color="#fff" />
                  <Text style={styles.buttonText}>Keep All</Text>
                </TouchableOpacity>
                {favoritedIndices.size > 0 && (
                  <TouchableOpacity
                    style={styles.deleteButton}
                    onPress={deleteUnstarredPhotos}
                    activeOpacity={0.8}
                  >
                    <Feather name="trash-2" size={18} color="#fff" />
                    <Text style={styles.buttonText}>Delete Unstarred</Text>
                  </TouchableOpacity>
                )}
              </>
            )}
          </View>
        </>
      ) : (
        <View style={styles.emptyContainer}>
          <Text style={styles.emptyText}>No photos to display</Text>
        </View>
      )}
      <SavedPopup
        visible={showPopup}
        onClose={() => setShowPopup(false)}
        memorySaved={memorySaved}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0A0F2C',
    paddingTop: 40,
    justifyContent: 'space-between',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
  },
  dateText: { color: '#fff', fontSize: 14, fontWeight: '600' },
  timeText: { color: '#fff', fontSize: 12 },
  counterText: { color: '#fff', fontSize: 14 },
  imageWrapper: {
    width: screenWidth,
    alignItems: 'flex-end',
    padding: 10,
  },
  fullImage: {
    width: screenWidth - 40,
    height: 400,
    borderRadius: 10,
    alignSelf: 'center',
  },
  starIcon: {
    position: 'absolute',
    bottom: 50,
    right: 10,
    borderRadius: 20,
    padding: 6,
    zIndex: 1000,
    elevation: 1000,
  },
  dotsContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginVertical: 10,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#ffffff60',
    marginHorizontal: 4,
  },
  activeDot: {
    backgroundColor: '#fff',
  },
  buttons: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
  },
  keepButton: {
    backgroundColor: '#1C1F3C',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 20,
  },
  deleteButton: {
    backgroundColor: '#1C1F3C',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 20,
    marginLeft: 10,
  },
  buttonText: {
    color: '#fff',
    marginLeft: 6,
    fontSize: 12,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyText: {
    color: '#fff',
    fontSize: 16,
  },
});

export default DetailScreen;