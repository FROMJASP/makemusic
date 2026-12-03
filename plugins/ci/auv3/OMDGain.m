#import <AudioToolbox/AudioToolbox.h>
#import <CoreAudioKit/CoreAudioKit.h>
#import <AVFoundation/AVFoundation.h>
#import <AppKit/AppKit.h>

@interface OMDGain : AUAudioUnit
@end
@implementation OMDGain {
    AUAudioUnitBusArray *_ins, *_outs;
    AUAudioUnitBus *_in, *_out;
    AUParameterTree *_tree;
    float _gain;
}
- (instancetype)initWithComponentDescription:(AudioComponentDescription)d options:(AudioComponentInstantiationOptions)o error:(NSError **)e {
    self = [super initWithComponentDescription:d options:o error:e];
    if (!self) return nil;
    AVAudioFormat *f = [[AVAudioFormat alloc] initStandardFormatWithSampleRate:48000 channels:2];
    _in = [[AUAudioUnitBus alloc] initWithFormat:f error:nil];
    _out = [[AUAudioUnitBus alloc] initWithFormat:f error:nil];
    _ins = [[AUAudioUnitBusArray alloc] initWithAudioUnit:self busType:AUAudioUnitBusTypeInput busses:@[_in]];
    _outs = [[AUAudioUnitBusArray alloc] initWithAudioUnit:self busType:AUAudioUnitBusTypeOutput busses:@[_out]];
    _gain = 0.5f;
    AUParameter *p = [AUParameterTree createParameterWithIdentifier:@"gain" name:@"Gain" address:0 min:0 max:1 unit:kAudioUnitParameterUnit_LinearGain unitName:nil flags:kAudioUnitParameterFlag_IsReadable|kAudioUnitParameterFlag_IsWritable valueStrings:nil dependentParameters:nil];
    p.value = 0.5f;
    _tree = [AUParameterTree createTreeWithChildren:@[p]];
    __unsafe_unretained OMDGain *me = self;
    _tree.implementorValueObserver = ^(AUParameter *param, AUValue v) { me->_gain = v; };
    _tree.implementorValueProvider = ^AUValue(AUParameter *param) { return me->_gain; };
    self.maximumFramesToRender = 4096;
    return self;
}
- (AUAudioUnitBusArray *)inputBusses { return _ins; }
- (AUAudioUnitBusArray *)outputBusses { return _outs; }
- (AUParameterTree *)parameterTree { return _tree; }
- (BOOL)allocateRenderResourcesAndReturnError:(NSError **)e { return [super allocateRenderResourcesAndReturnError:e]; }
- (AUInternalRenderBlock)internalRenderBlock {
    float *g = &_gain;
    return ^AUAudioUnitStatus(AudioUnitRenderActionFlags *flags, const AudioTimeStamp *ts, AUAudioFrameCount n, NSInteger bus, AudioBufferList *out, const AURenderEvent *ev, AURenderPullInputBlock pull) {
        AudioUnitRenderActionFlags f = 0;
        AUAudioUnitStatus st = pull(&f, ts, n, 0, out);
        if (st) return st;
        for (UInt32 b = 0; b < out->mNumberBuffers; b++) {
            float *d = out->mBuffers[b].mData;
            for (UInt32 i = 0; i < n; i++) d[i] *= *g;
        }
        return noErr;
    };
}
@end

@interface OMDView : NSView
@end
@implementation OMDView
- (void)drawRect:(NSRect)r {
    [[NSColor colorWithRed:0.1 green:0.6 blue:0.3 alpha:1] setFill];
    NSRectFill(self.bounds);
    [@"OMD AUv3 test" drawAtPoint:NSMakePoint(20, 20) withAttributes:@{NSFontAttributeName:[NSFont boldSystemFontOfSize:28], NSForegroundColorAttributeName:NSColor.whiteColor}];
}
@end

@interface OMDViewController : AUViewController <AUAudioUnitFactory>
@end
@implementation OMDViewController
- (void)loadView { self.view = [[OMDView alloc] initWithFrame:NSMakeRect(0, 0, 420, 180)]; self.preferredContentSize = NSMakeSize(420, 180); }
- (AUAudioUnit *)createAudioUnitWithComponentDescription:(AudioComponentDescription)d error:(NSError **)e {
    return [[OMDGain alloc] initWithComponentDescription:d error:e];
}
@end
